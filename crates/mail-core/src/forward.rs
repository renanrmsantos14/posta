//! Encaminhar por regra: monta o encaminhamento ("Enc: …", com anexos) e decide quando NÃO encaminhar (antilaço).
//! O envio sai pela fila de sempre (`send::send_forward` / `Store::enqueue_forward`); aqui só há lógica sem rede.
//! "Aplicar agora" nunca encaminha: só mensagem nova que chega, e no máximo uma vez por mensagem e destino.

use mail_parser::MessageParser;
use rusqlite::params;

use crate::imap_sync;
use crate::send::{Outgoing, AUTO_FORWARDED, FORWARD_HEADER};
use crate::store::Store;
use crate::Result;

/// Mensagens mais velhas que isto não são encaminhadas (um sync grande de conta nova não vira envio em massa).
pub const MAX_AGE_SECS: i64 = 2 * 86_400;
/// Teto de encaminhamentos por rodada de sync.
pub const MAX_PER_RUN: usize = 20;

/// Por que uma mensagem não deve ser encaminhada.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Skip {
    /// Já é um encaminhamento automático (nosso cabeçalho ou `Auto-Submitted: auto-forwarded`): quebra o laço.
    AlreadyForwarded,
    /// Enviada pela própria conta ou por um alias.
    FromSelf,
    /// O destino é a própria conta ou um alias.
    ToSelf,
    /// Aviso de entrega (`Return-Path: <>`) ou resposta automática de robô: encaminhar alimentaria laços.
    Bounce,
    /// Endereço de destino inválido.
    InvalidTarget,
}

impl Skip {
    pub fn why(self) -> &'static str {
        match self {
            Skip::AlreadyForwarded => "já é um encaminhamento automático",
            Skip::FromSelf => "foi enviada pela própria conta",
            Skip::ToSelf => "o destino é a própria conta",
            Skip::Bounce => "é aviso de entrega ou resposta automática",
            Skip::InvalidTarget => "endereço de destino inválido",
        }
    }
}

/// Endereço puro em minúsculas de `end@x.com` ou `Nome <end@x.com>`.
pub fn address_of(s: &str) -> String {
    let s = s.trim();
    let inner = match (s.rfind('<'), s.rfind('>')) {
        (Some(a), Some(b)) if a < b => &s[a + 1..b],
        _ => s,
    };
    inner.trim().to_lowercase()
}

/// Valores do cabeçalho `name` no bloco de cabeçalhos do email bruto (minúsculos, sem dobra de linha).
fn header_values(raw: &[u8], name: &str) -> Vec<String> {
    let end = raw.windows(4).position(|w| w == b"\r\n\r\n").or_else(|| raw.windows(2).position(|w| w == b"\n\n")).unwrap_or(raw.len());
    let head = String::from_utf8_lossy(&raw[..end]).to_lowercase();
    let name = name.to_lowercase();
    head.lines()
        .filter(|l| !l.starts_with([' ', '\t']))
        .filter_map(|l| l.split_once(':'))
        .filter(|(n, _)| n.trim() == name)
        .map(|(_, v)| v.trim().to_string())
        .collect()
}

/// A mensagem `raw` (de `from`) deve ficar sem encaminhar para `target`? `own` = endereços da conta e aliases.
pub fn blocked(raw: &[u8], from: &str, own: &[String], target: &str) -> Option<Skip> {
    if !crate::rules::valid_forward_address(target) {
        return Some(Skip::InvalidTarget);
    }
    if !header_values(raw, FORWARD_HEADER).is_empty() || header_values(raw, "auto-submitted").iter().any(|v| v.starts_with(AUTO_FORWARDED)) {
        return Some(Skip::AlreadyForwarded);
    }
    let is_own = |a: &str| {
        let a = address_of(a);
        own.iter().any(|o| address_of(o) == a)
    };
    if is_own(from) {
        return Some(Skip::FromSelf);
    }
    if is_own(target) {
        return Some(Skip::ToSelf);
    }
    // Aviso de entrega e resposta automática de robô: encaminhar isso é o jeito clássico de criar um laço.
    // (Outros `Auto-Submitted`, como `auto-generated` de notificações, seguem: é o uso principal da regra.)
    if header_values(raw, "return-path").iter().any(|v| v == "<>") || header_values(raw, "auto-submitted").iter().any(|v| v.starts_with("auto-replied")) {
        return Some(Skip::Bounce);
    }
    None
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// "Enc: assunto", sem empilhar prefixos ("Enc: Enc: …").
fn forward_subject(subject: &str) -> String {
    let s = subject.trim();
    let low = s.to_lowercase();
    if ["enc:", "fwd:", "fw:"].iter().any(|p| low.starts_with(p)) {
        return s.to_string();
    }
    if s.is_empty() {
        "Enc: (sem assunto)".to_string()
    } else {
        format!("Enc: {s}")
    }
}

/// Monta o encaminhamento da mensagem `raw` para `target`: assunto "Enc: …", cabeçalho da original no corpo
/// (texto e HTML, quando houver) e os mesmos anexos.
pub fn build(raw: &[u8], target: &str) -> Outgoing {
    let m = imap_sync::parse(0, raw, false, false, 0, "");
    let date = MessageParser::default().parse(raw).and_then(|p| p.date().map(|d| d.to_rfc822())).unwrap_or_default();
    let who = if m.from_name.is_empty() { m.from_addr.clone() } else { format!("{} <{}>", m.from_name, m.from_addr) };
    let subject = if m.subject.trim().is_empty() { "(sem assunto)".to_string() } else { m.subject.clone() };
    let mut head = vec!["---------- Mensagem encaminhada ----------".to_string(), format!("De: {who}")];
    if !date.is_empty() {
        head.push(format!("Data: {date}"));
    }
    head.push(format!("Assunto: {subject}"));
    if !m.to_addrs.is_empty() {
        head.push(format!("Para: {}", m.to_addrs));
    }
    if !m.cc_addrs.is_empty() {
        head.push(format!("Cc: {}", m.cc_addrs));
    }
    let body = format!("{}\n\n{}", head.join("\n"), m.body_text.trim_end());
    let html = (!m.body_html.trim().is_empty()).then(|| {
        let head_html = head.iter().map(|l| esc(l)).collect::<Vec<_>>().join("<br>");
        format!("<div>{head_html}</div><br>{}", m.body_html)
    });
    Outgoing {
        to: target.trim().to_string(),
        subject: forward_subject(&m.subject),
        body,
        html,
        cc: String::new(),
        bcc: String::new(),
        attachments: crate::attachments::to_outgoing(raw, &m.attachments),
        from: None,
        importance: None,
    }
}

impl Store {
    fn ensure_forwarded_table(&self) -> Result<()> {
        // Tabela de dados do usuário criada sob demanda: não depende de revisão do esquema e sobrevive a recriações.
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS forwarded (
               account TEXT NOT NULL, msg_key TEXT NOT NULL, target TEXT NOT NULL, at INTEGER NOT NULL,
               PRIMARY KEY (account, msg_key, target)
             )",
        )?;
        Ok(())
    }

    /// Já encaminhamos esta mensagem (`msg_key`: Message-ID, ou `uid:N`) para este destino?
    pub fn forward_done(&self, account: &str, msg_key: &str, target: &str) -> Result<bool> {
        self.ensure_forwarded_table()?;
        Ok(self.conn.query_row(
            "SELECT COUNT(*) FROM forwarded WHERE account = ?1 AND msg_key = ?2 AND target = ?3",
            params![account, msg_key, target.trim().to_lowercase()],
            |r| r.get::<_, i64>(0),
        )? > 0)
    }

    /// Anota o encaminhamento (enviado ou na Caixa de saída): a mesma mensagem não sai duas vezes.
    pub fn mark_forwarded(&self, account: &str, msg_key: &str, target: &str, now: i64) -> Result<()> {
        self.ensure_forwarded_table()?;
        self.conn.execute(
            "INSERT OR IGNORE INTO forwarded (account, msg_key, target, at) VALUES (?1, ?2, ?3, ?4)",
            params![account, msg_key, target.trim().to_lowercase(), now],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RAW: &str = "From: Ana <ana@x.com>\r\nTo: eu@exemplo.com\r\nSubject: Boleto de novembro\r\nDate: Mon, 02 Nov 2026 10:00:00 +0000\r\nMessage-ID: <1@x.com>\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nSegue o boleto.\r\n";
    fn own() -> Vec<String> {
        vec!["eu@exemplo.com".into(), "Apelido <alias@exemplo.com>".into()]
    }

    fn with_header(h: &str) -> Vec<u8> {
        format!("{h}\r\n{RAW}").into_bytes()
    }

    #[test]
    fn mensagem_comum_pode_ser_encaminhada() {
        assert_eq!(blocked(RAW.as_bytes(), "ana@x.com", &own(), "chefe@y.com"), None);
        assert_eq!(blocked(&with_header("Auto-Submitted: auto-generated"), "ana@x.com", &own(), "chefe@y.com"), None, "notificação de robô segue");
        assert_eq!(blocked(&with_header("Precedence: bulk"), "ana@x.com", &own(), "chefe@y.com"), None);
    }

    #[test]
    fn trava_contra_laco() {
        let t = "chefe@y.com";
        assert_eq!(blocked(&with_header("Auto-Submitted: auto-forwarded"), "ana@x.com", &own(), t), Some(Skip::AlreadyForwarded));
        assert_eq!(blocked(&with_header("auto-submitted:  Auto-Forwarded"), "ana@x.com", &own(), t), Some(Skip::AlreadyForwarded), "caixa não importa");
        assert_eq!(blocked(&with_header("X-Posta-Forwarded: 1"), "ana@x.com", &own(), t), Some(Skip::AlreadyForwarded));
        assert_eq!(blocked(RAW.as_bytes(), "EU@exemplo.com", &own(), t), Some(Skip::FromSelf));
        assert_eq!(blocked(RAW.as_bytes(), "Apelido <alias@exemplo.com>", &own(), t), Some(Skip::FromSelf), "alias também é a própria conta");
        assert_eq!(blocked(RAW.as_bytes(), "ana@x.com", &own(), "Alias@Exemplo.com"), Some(Skip::ToSelf));
        assert_eq!(blocked(RAW.as_bytes(), "ana@x.com", &own(), "eu@exemplo.com"), Some(Skip::ToSelf));
        assert_eq!(blocked(&with_header("Return-Path: <>"), "ana@x.com", &own(), t), Some(Skip::Bounce));
        assert_eq!(blocked(&with_header("Auto-Submitted: auto-replied"), "ana@x.com", &own(), t), Some(Skip::Bounce));
        assert_eq!(blocked(RAW.as_bytes(), "ana@x.com", &own(), "sem-arroba"), Some(Skip::InvalidTarget));
        // O corpo não conta: só o bloco de cabeçalhos.
        let body = format!("{RAW}\r\nAuto-Submitted: auto-forwarded\r\n");
        assert_eq!(blocked(body.as_bytes(), "ana@x.com", &own(), t), None);
    }

    #[test]
    fn monta_o_encaminhamento_com_assunto_e_cabecalho() {
        let out = build(RAW.as_bytes(), " chefe@y.com ");
        assert_eq!(out.to, "chefe@y.com");
        assert_eq!(out.subject, "Enc: Boleto de novembro");
        assert!(out.body.contains("Mensagem encaminhada") && out.body.contains("De: Ana <ana@x.com>") && out.body.contains("Segue o boleto."), "{}", out.body);
        assert!(out.body.contains("Para: eu@exemplo.com") && out.body.contains("Assunto: Boleto de novembro"));
        assert!(out.html.is_none() && out.attachments.is_empty() && out.from.is_none());
        // Sem empilhar prefixos.
        let re = RAW.replace("Boleto de novembro", "Enc: Boleto");
        assert_eq!(build(re.as_bytes(), "a@b.com").subject, "Enc: Boleto");
        let none = RAW.replace("Subject: Boleto de novembro\r\n", "");
        assert_eq!(build(none.as_bytes(), "a@b.com").subject, "Enc: (sem assunto)");
    }

    #[test]
    fn mantem_html_e_anexos() {
        let raw = "From: ana@x.com\r\nTo: eu@exemplo.com\r\nSubject: Fatura\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=B\r\n\r\n--B\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Olá <b>mundo</b></p>\r\n--B\r\nContent-Type: application/pdf; name=\"fatura.pdf\"\r\nContent-Disposition: attachment; filename=\"fatura.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\nSGVsbG8=\r\n--B--\r\n";
        let out = build(raw.as_bytes(), "a@b.com");
        assert_eq!(out.attachments.len(), 1);
        assert_eq!(out.attachments[0].name, "fatura.pdf");
        let html = out.html.expect("html original preservado");
        assert!(html.contains("<b>mundo</b>") && html.contains("Mensagem encaminhada"), "{html}");
        assert!(out.body.contains("Olá"), "texto para quem não lê HTML: {}", out.body);
    }

    #[test]
    fn encaminha_uma_vez_por_mensagem_e_destino() {
        let s = Store::open_in_memory().unwrap();
        assert!(!s.forward_done("a", "1@x.com", "Y@y.com").unwrap());
        s.mark_forwarded("a", "1@x.com", "Y@y.com", 10).unwrap();
        s.mark_forwarded("a", "1@x.com", "y@y.com", 11).unwrap();
        assert!(s.forward_done("a", "1@x.com", "y@Y.com").unwrap());
        assert!(!s.forward_done("a", "1@x.com", "z@y.com").unwrap(), "outro destino");
        assert!(!s.forward_done("a", "2@x.com", "y@y.com").unwrap(), "outra mensagem");
        assert!(!s.forward_done("b", "1@x.com", "y@y.com").unwrap(), "outra conta");
    }
}
