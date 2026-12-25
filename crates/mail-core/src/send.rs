//! Envio por SMTP. Depois de entregue, guarda a cópia em Enviados e marca a original como respondida.

use imap::types::Flag;
use base64::Engine;
use lettre::message::{header, Attachment, Mailbox, Mailboxes, MultiPart, SinglePart};
use lettre::transport::smtp::authentication::{Credentials, Mechanism};
use lettre::{Message, SmtpTransport, Transport};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::sync::{LazyLock, Mutex};

use crate::folders::{pick, Role};
use crate::utf7;
use crate::imap_sync::{connect, AuthMode, ImapAccount, ImapSession, Security};
use crate::store::ReplyRef;
use crate::{Error, Result};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Outgoing {
    /// Um ou mais endereços separados por vírgula ou ponto e vírgula.
    pub to: String,
    pub subject: String,
    /// Texto simples (parte `text/plain`); a UI o gera a partir do HTML.
    pub body: String,
    /// Corpo formatado; quando presente a mensagem sai como `multipart/alternative` (texto + HTML).
    #[serde(default)]
    pub html: Option<String>,
    /// Cópia visível (vários endereços, como em `to`).
    #[serde(default)]
    pub cc: String,
    /// Cópia oculta.
    #[serde(default)]
    pub bcc: String,
    #[serde(default)]
    pub attachments: Vec<OutAttachment>,
    /// Remetente alternativo (alias da conta): `end@x.com` ou `Nome <end@x.com>`. Ausente = o endereço da conta.
    #[serde(default)]
    pub from: Option<String>,
    /// `high` ou `low`; ausente (ou qualquer outro valor) = normal, sem cabeçalho.
    #[serde(default)]
    pub importance: Option<String>,
}

/// Endereço de uma linha `end@x.com` ou `Nome <end@x.com>`, em minúsculas.
fn addr_of(s: &str) -> String {
    let s = s.trim();
    let inner = match (s.rfind('<'), s.rfind('>')) {
        (Some(a), Some(b)) if a < b => &s[a + 1..b],
        _ => s,
    };
    inner.trim().to_lowercase()
}

/// O `from` só vale se for o endereço da conta ou um dos aliases cadastrados (uma linha por alias).
pub fn from_allowed(username: &str, aliases: &str, from: &str) -> bool {
    let want = addr_of(from);
    want == addr_of(username) || aliases.lines().any(|l| !l.trim().is_empty() && addr_of(l) == want)
}

/// Arquivo anexado ao rascunho; o conteúdo vem em base64.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OutAttachment {
    pub name: String,
    #[serde(default)]
    pub mime: String,
    pub data: String,
}

/// Limite do total anexado (antes do base64), abaixo do que a maioria dos servidores aceita.
pub const MAX_ATTACHMENTS_BYTES: usize = 25 * 1024 * 1024;

#[derive(Debug, Default, Serialize, PartialEq, Eq)]
pub struct SendReport {
    pub saved_to_sent: bool,
    /// A mensagem saiu, mas algo depois do envio falhou (ex.: cópia em Enviados).
    pub warning: Option<String>,
    /// Sem rede: a mensagem foi para a Caixa de saída e sai quando a conexão voltar.
    pub queued: bool,
}

fn mailboxes(to: &str) -> Result<Vec<Mailbox>> {
    let list: Vec<Mailbox> = to
        .split([',', ';'])
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.parse().map_err(|_| Error::Invalid(format!("endereço inválido: {s}"))))
        .collect::<Result<_>>()?;
    Ok(list)
}

fn recipients(to: &str) -> Result<Mailboxes> {
    let list = mailboxes(to)?;
    if list.is_empty() {
        return Err(Error::Invalid("informe ao menos um destinatário".into()));
    }
    Ok(list.into_iter().collect())
}

fn attachment_part(a: &OutAttachment, data: Vec<u8>) -> Result<SinglePart> {
    // Mensagem anexada ("Encaminhar como anexo"): a RFC 2046 não admite base64 em message/rfc822.
    if a.mime.trim().eq_ignore_ascii_case(crate::eml_attach::EML_MIME) {
        return Ok(crate::eml_attach::part(&a.name, data));
    }
    let mime = if a.mime.is_empty() { "application/octet-stream" } else { a.mime.as_str() };
    let ct = header::ContentType::parse(mime)
        .or_else(|_| header::ContentType::parse("application/octet-stream"))
        .map_err(|_| Error::Invalid(format!("tipo inválido: {mime}")))?;
    Ok(Attachment::new(crate::attachments::safe_name(&a.name)).body(data, ct))
}

/// Imagem que o editor embutiu no HTML (`<img src="data:image/...;base64,...">`), já decodificada.
struct InlineImage {
    cid: String,
    mime: &'static str,
    ext: &'static str,
    data: Vec<u8>,
}

/// Tira do HTML as imagens `data:` e põe `cid:` no lugar: Outlook e Gmail não mostram `data:`, só a parte
/// `multipart/related`. A mesma imagem repetida vira uma parte só. O que não é imagem válida fica como veio.
fn extract_inline(html: &str) -> (String, Vec<InlineImage>) {
    const MARK: &str = "src=\"data:image/";
    let mut out = String::with_capacity(html.len());
    let mut images: Vec<InlineImage> = Vec::new();
    let mut rest = html;
    while let Some(at) = rest.find(MARK) {
        let value = &rest[at + MARK.len()..];
        let Some(end) = value.find('"') else { break };
        let image = value[..end].split_once(";base64,").and_then(|(kind, data)| {
            let (mime, ext) = match kind {
                "png" => ("image/png", "png"),
                "jpeg" | "jpg" => ("image/jpeg", "jpg"),
                "gif" => ("image/gif", "gif"),
                "webp" => ("image/webp", "webp"),
                _ => return None,
            };
            let clean: String = data.chars().filter(|c| !c.is_whitespace()).collect();
            let data = base64::engine::general_purpose::STANDARD.decode(clean).ok()?;
            (!data.is_empty()).then_some((mime, ext, data))
        });
        let Some((mime, ext, data)) = image else {
            let keep = at + MARK.len();
            out.push_str(&rest[..keep]);
            rest = &rest[keep..];
            continue;
        };
        let i = images.iter().position(|img| img.mime == mime && img.data == data).unwrap_or_else(|| {
            // O `cid` sai do conteúdo: estável entre o envio e a cópia em Enviados, e único dentro da mensagem.
            let mut h = std::collections::hash_map::DefaultHasher::new();
            data.hash(&mut h);
            images.push(InlineImage { cid: format!("img{}.{:016x}@posta", images.len() + 1, h.finish()), mime, ext, data });
            images.len() - 1
        });
        out.push_str(&rest[..at]);
        out.push_str("src=\"cid:");
        out.push_str(&images[i].cid);
        rest = &value[end..];
    }
    out.push_str(rest);
    (out, images)
}

/// Monta a mensagem. Em resposta, In-Reply-To e References mantêm a conversa agrupada.
pub fn build(acc: &ImapAccount, out: &Outgoing, reply: Option<&ReplyRef>) -> Result<Message> {
    build_with(acc, out, reply, Auto::No)
}

/// Como a mensagem foi gerada: por uma pessoa, resposta automática (férias) ou encaminhamento por regra.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Auto {
    No,
    Reply,
    /// Leva `Auto-Submitted: auto-forwarded` e `X-Posta-Forwarded`: o app não reencaminha mensagem que já os traga.
    Forward,
}

/// Valor do cabeçalho de encaminhamento automático e o cabeçalho próprio (lidos por `forward::blocked`).
pub const AUTO_FORWARDED: &str = "auto-forwarded";
pub const FORWARD_HEADER: &str = "X-Posta-Forwarded";

/// Cabeçalho `Auto-Submitted: auto-replied` (RFC 3834): outros robôs não respondem de volta.
#[derive(Debug, Clone)]
struct AutoSubmitted(&'static str);

impl header::Header for AutoSubmitted {
    fn name() -> header::HeaderName {
        header::HeaderName::new_from_ascii_str("Auto-Submitted")
    }
    fn parse(_: &str) -> std::result::Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        Ok(Self("auto-replied"))
    }
    fn display(&self) -> header::HeaderValue {
        header::HeaderValue::new(Self::name(), self.0.to_string())
    }
}

/// Cabeçalhos de importância (`Importance: high|low`, `X-Priority: 1|5`), que o lettre não modela.
macro_rules! text_header {
    ($t:ident, $name:literal) => {
        #[derive(Debug, Clone)]
        struct $t(&'static str);
        impl header::Header for $t {
            fn name() -> header::HeaderName {
                header::HeaderName::new_from_ascii_str($name)
            }
            fn parse(_: &str) -> std::result::Result<Self, Box<dyn std::error::Error + Send + Sync>> {
                Err("somente envio".into())
            }
            fn display(&self) -> header::HeaderValue {
                header::HeaderValue::new(Self::name(), self.0.to_string())
            }
        }
    };
}
text_header!(ImportanceHdr, "Importance");
text_header!(XPriorityHdr, "X-Priority");
text_header!(XPostaForwarded, "X-Posta-Forwarded");

fn build_with(acc: &ImapAccount, out: &Outgoing, reply: Option<&ReplyRef>, auto: Auto) -> Result<Message> {
    let account_name = acc.name.clone().filter(|n| !n.trim().is_empty());
    let from = match out.from.as_deref().map(str::trim).filter(|f| !f.is_empty()) {
        Some(f) => {
            let m: Mailbox = f.parse().map_err(|_| Error::Invalid(format!("remetente inválido: {f}")))?;
            // Alias sem nome próprio usa o nome da conta.
            Mailbox::new(m.name.clone().or(account_name), m.email)
        }
        None => {
            let addr: lettre::Address =
                acc.username.parse().map_err(|_| Error::Invalid(format!("remetente inválido: {}", acc.username)))?;
            Mailbox::new(account_name, addr)
        }
    };
    let mut b = Message::builder().from(from).subject(out.subject.trim()).message_id(None);
    b = b.mailbox(header::To::from(recipients(&out.to)?));
    match auto {
        Auto::No => {}
        Auto::Reply => b = b.header(AutoSubmitted("auto-replied")),
        Auto::Forward => b = b.header(AutoSubmitted(AUTO_FORWARDED)).header(XPostaForwarded("1")),
    }
    match out.importance.as_deref() {
        Some("high") => b = b.header(ImportanceHdr("high")).header(XPriorityHdr("1")),
        Some("low") => b = b.header(ImportanceHdr("low")).header(XPriorityHdr("5")),
        _ => {}
    }
    if let Some(r) = reply.filter(|r| !r.message_id.is_empty()) {
        let parent = format!("<{}>", r.message_id);
        let refs = r
            .refs
            .split_whitespace()
            .map(|id| format!("<{id}>"))
            .chain(std::iter::once(parent.clone()))
            .collect::<Vec<_>>()
            .join(" ");
        b = b.in_reply_to(parent).references(refs);
    }
    let cc = mailboxes(&out.cc)?;
    if !cc.is_empty() {
        b = b.mailbox(header::Cc::from(cc.into_iter().collect::<Mailboxes>()));
    }
    let bcc = mailboxes(&out.bcc)?;
    if !bcc.is_empty() {
        b = b.mailbox(header::Bcc::from(bcc.into_iter().collect::<Mailboxes>()));
    }
    let mut total = 0;
    // Texto e HTML como alternativas; com imagens embutidas, o HTML vai num `related` junto com elas.
    let rich = match out.html.as_deref().filter(|h| !h.trim().is_empty()) {
        Some(h) => {
            let (h, images) = extract_inline(h);
            let alt = MultiPart::alternative().singlepart(SinglePart::plain(out.body.clone()));
            if images.is_empty() {
                Some(alt.singlepart(SinglePart::html(h)))
            } else {
                let mut related = MultiPart::related().singlepart(SinglePart::html(h));
                for (n, img) in images.into_iter().enumerate() {
                    total += img.data.len();
                    let ct = header::ContentType::parse(img.mime).map_err(|_| Error::Invalid(format!("tipo inválido: {}", img.mime)))?;
                    related = related.singlepart(Attachment::new_inline_with_name(img.cid, format!("image{:03}.{}", n + 1, img.ext)).body(img.data, ct));
                }
                Some(alt.multipart(related))
            }
        }
        None => None,
    };
    if total > MAX_ATTACHMENTS_BYTES {
        return Err(Error::Invalid("as imagens do texto passam de 25 MB no total".into()));
    }
    if out.attachments.is_empty() {
        return Ok(match rich {
            Some(alt) => b.multipart(alt)?,
            None => b.header(header::ContentType::TEXT_PLAIN).body(out.body.clone())?,
        });
    }
    let mut multi = match rich {
        Some(alt) => MultiPart::mixed().multipart(alt),
        None => MultiPart::mixed().singlepart(SinglePart::plain(out.body.clone())),
    };

    for a in &out.attachments {
        let data = base64::engine::general_purpose::STANDARD
            .decode(a.data.trim())
            .map_err(|_| Error::Invalid(format!("anexo corrompido: {}", a.name)))?;
        total += data.len();
        if total > MAX_ATTACHMENTS_BYTES {
            return Err(Error::Invalid("anexos e imagens do texto passam de 25 MB no total".into()));
        }
        multi = multi.singlepart(attachment_part(a, data)?);
    }
    Ok(b.multipart(multi)?)
}

fn transport(acc: &ImapAccount) -> Result<SmtpTransport> {
    let s = acc.smtp();
    let builder = match s.security {
        Security::Tls => SmtpTransport::relay(&s.host)?,
        Security::StartTls => SmtpTransport::starttls_relay(&s.host)?,
        Security::Plaintext => SmtpTransport::builder_dangerous(&s.host),
    };
    let builder = builder.port(s.port).credentials(Credentials::new(acc.username.clone(), acc.password.clone()));
    Ok(match acc.auth {
        AuthMode::Password => builder,
        _ => builder.authentication(vec![Mechanism::Xoauth2]),
    }
    .build())
}

/// Um transporte (com pool de conexões do lettre) por conta. Dura enquanto servidor, usuário e senha/token forem os mesmos.
static POOLS: LazyLock<Mutex<HashMap<String, (u64, SmtpTransport)>>> = LazyLock::new(Default::default);

fn fingerprint(acc: &ImapAccount) -> u64 {
    let s = acc.smtp();
    let mut h = std::collections::hash_map::DefaultHasher::new();
    (&s.host, s.port, format!("{:?}", s.security), &acc.username, &acc.password, format!("{:?}", acc.auth)).hash(&mut h);
    h.finish()
}

fn pooled(acc: &ImapAccount) -> Result<SmtpTransport> {
    let key = fingerprint(acc);
    let mut pools = POOLS.lock().unwrap_or_else(|p| p.into_inner());
    if let Some((k, t)) = pools.get(&acc.id) {
        if *k == key {
            return Ok(t.clone());
        }
    }
    let t = transport(acc)?;
    pools.insert(acc.id.clone(), (key, t.clone()));
    Ok(t)
}

/// Descarta o pool da conta (conta removida): fecha as conexões ociosas.
pub fn forget(account_id: &str) {
    if let Some((_, t)) = POOLS.lock().unwrap_or_else(|p| p.into_inner()).remove(account_id) {
        t.shutdown();
    }
}

/// A conexão em si morreu (reset, EOF, ociosa demais): não é recusa do servidor, TLS, prazo nem erro de uso.
fn connection_died(e: &lettre::transport::smtp::Error) -> bool {
    !(e.is_permanent() || e.is_transient() || e.is_client() || e.is_response() || e.is_tls() || e.is_timeout())
}

/// Entrega a mensagem pela conexão guardada da conta. Se a conexão reaproveitada tiver caído (servidor encerra
/// conexões ociosas), descarta o pool, reconecta e tenta mais uma vez.
pub fn deliver(acc: &ImapAccount, msg: &Message) -> Result<()> {
    match pooled(acc)?.send(msg) {
        Ok(_) => Ok(()),
        Err(e) if connection_died(&e) => {
            forget(&acc.id);
            pooled(acc)?.send(msg)?;
            Ok(())
        }
        Err(e) => Err(e.into()),
    }
}

/// Testa o login no servidor SMTP (usado ao editar a conta, antes de salvar).
pub fn check_smtp(acc: &ImapAccount) -> Result<()> {
    crate::oauth::with_fresh_token_retry(acc, is_smtp_auth_error, |a| {
        if transport(a)?.test_connection()? {
            Ok(())
        } else {
            Err(Error::Invalid("o servidor SMTP recusou a conexão".into()))
        }
    })
}

/// 535 (credenciais recusadas), 530/534 (autenticação exigida ou fraca demais) e 454 (falha temporária de autenticação).
fn is_smtp_auth_error(e: &Error) -> bool {
    matches!(e, Error::Smtp(s) if s.status().is_some_and(|c| matches!(c.to_string().as_str(), "535" | "534" | "530" | "454")))
}

/// O Gmail já guarda no Enviados o que passa pelo SMTP; copiar duplicaria.
fn server_saves_sent(acc: &ImapAccount) -> bool {
    acc.host.ends_with("gmail.com") || acc.host.ends_with("googlemail.com")
}

fn sent_folder(session: &mut ImapSession) -> Result<String> {
    let (listed, delimiter) = crate::imap_sync::list_folders(session)?;
    if let Some(f) = pick(&listed).into_iter().find(|f| f.role == Role::Sent) {
        return Ok(f.name);
    }
    crate::imap_sync::create_system_folder(session, &listed, delimiter.as_deref(), "Sent")
}

fn after_send(acc: &ImapAccount, raw: &[u8], reply: Option<&ReplyRef>) -> Result<bool> {
    let mut session = connect(acc)?;
    let save = !server_saves_sent(acc);
    if save {
        let folder = sent_folder(&mut session)?;
        session.append(&utf7::encode(&folder), raw).flag(Flag::Seen).finish()?;
    }
    if let Some(r) = reply {
        session.select(utf7::encode(&r.mailbox))?;
        session.uid_store(r.uid.to_string(), "+FLAGS.SILENT (\\Answered)")?;
    }
    session.logout().ok();
    Ok(save)
}

/// Envia. Só falha se a mensagem não saiu; problemas depois do envio viram aviso.
pub fn send(acc: &ImapAccount, out: &Outgoing, reply: Option<&ReplyRef>) -> Result<SendReport> {
    send_with(acc, out, reply, Auto::No)
}

/// Envia uma resposta automática (marcada como `Auto-Submitted`).
pub fn send_auto(acc: &ImapAccount, out: &Outgoing, reply: Option<&ReplyRef>) -> Result<SendReport> {
    send_with(acc, out, reply, Auto::Reply)
}

/// Envia um encaminhamento feito por regra (marcado como `auto-forwarded`).
pub fn send_forward(acc: &ImapAccount, out: &Outgoing, reply: Option<&ReplyRef>) -> Result<SendReport> {
    send_with(acc, out, reply, Auto::Forward)
}

fn send_with(acc: &ImapAccount, out: &Outgoing, reply: Option<&ReplyRef>, auto: Auto) -> Result<SendReport> {
    let msg = build_with(acc, out, reply, auto)?;
    let raw = msg.formatted();
    crate::oauth::with_fresh_token_retry(acc, is_smtp_auth_error, |a| deliver(a, &msg))?;
    Ok(match after_send(acc, &raw, reply) {
        Ok(saved_to_sent) => SendReport { saved_to_sent, warning: None, queued: false },
        Err(e) => SendReport {
            saved_to_sent: false,
            warning: Some(format!("Enviada, mas não foi possível guardar em Enviados: {e}")),
            queued: false,
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn acc() -> ImapAccount {
        ImapAccount {
            id: "eu@exemplo.com".into(),
            host: "imap.exemplo.com".into(),
            port: 993,
            security: Security::Tls,
            username: "eu@exemplo.com".into(),
            name: None,
            smtp: None,
            auth: AuthMode::Password,
            password: String::new(),
        }
    }

    fn out(to: &str) -> Outgoing {
        Outgoing { to: to.into(), subject: "Re: Orçamento".into(), body: "Combinado, até amanhã.".into(), html: None, cc: String::new(), bcc: String::new(), attachments: vec![], from: None, importance: None }
    }

    #[test]
    fn resposta_leva_cabecalhos_da_conversa() {
        let r = ReplyRef {
            account: "eu@exemplo.com".into(),
            mailbox: "INBOX".into(),
            uid: 3,
            message_id: "b@x".into(),
            refs: "a@x".into(),
        };
        let raw = String::from_utf8(build(&acc(), &out("Ana <ana@x.com>; bia@x.com"), Some(&r)).unwrap().formatted()).unwrap();
        assert!(raw.contains("In-Reply-To: <b@x>"), "{raw}");
        assert!(raw.contains("References: <a@x> <b@x>"), "{raw}");
        assert!(raw.contains("ana@x.com") && raw.contains("bia@x.com"));
        assert!(raw.contains("Message-ID: <"));
    }

    #[test]
    fn destinatario_invalido_ou_vazio_falha() {
        assert!(matches!(build(&acc(), &out("sem-arroba"), None), Err(Error::Invalid(_))));
        assert!(matches!(build(&acc(), &out(" , "), None), Err(Error::Invalid(_))));
    }

    /// Anexos como o leitor os lista ao receber essa mensagem.
    fn listed(raw: &[u8]) -> Vec<crate::Attachment> {
        crate::imap_sync::parse(1, raw, false, false, 0, "").attachments
    }

    fn att(name: &str, mime: &str, bytes: &[u8]) -> OutAttachment {
        OutAttachment { name: name.into(), mime: mime.into(), data: base64::engine::general_purpose::STANDARD.encode(bytes) }
    }

    #[test]
    fn cc_e_bcc_entram_no_envelope_e_so_cc_no_cabecalho() {
        let mut o = out("ana@x.com");
        o.cc = "Bia <bia@x.com>; caio@x.com".into();
        o.bcc = "dan@x.com, ,".into();
        let m = build(&acc(), &o, None).unwrap();
        let to: Vec<String> = m.envelope().to().iter().map(|a| a.to_string()).collect();
        assert_eq!(to, ["ana@x.com", "bia@x.com", "caio@x.com", "dan@x.com"]);
        let raw = String::from_utf8(m.formatted()).unwrap();
        assert!(raw.contains("Cc: ") && raw.contains("bia@x.com"), "{raw}");
        assert!(!raw.contains("dan@x.com"), "Bcc vazou no cabeçalho: {raw}");
        o.cc = "ruim".into();
        assert!(matches!(build(&acc(), &o, None), Err(Error::Invalid(_))));
    }

    #[test]
    fn anexos_viram_multipart_mixed() {
        let mut o = out("ana@x.com");
        o.attachments = vec![att("relatório.pdf", "application/pdf", b"%PDF-1.4 oi"), att("../x.bin", "", &[0, 1, 2, 255])];
        let raw = build(&acc(), &o, None).unwrap().formatted();
        let text = String::from_utf8_lossy(&raw);
        assert!(text.contains("multipart/mixed"), "{text}");
        let parsed = mail_parser::MessageParser::default().parse(&raw).unwrap();
        let l = listed(&raw);
        assert_eq!(l.len(), 2, "{l:?}");
        assert_eq!((l[0].name.as_str(), l[0].mime.as_str(), l[0].size), ("relatório.pdf", "application/pdf", 11));
        assert_eq!((l[1].name.as_str(), l[1].mime.as_str()), ("x.bin", "application/octet-stream"));
        let (_, data) = crate::attachments::extract(&raw, 1).unwrap();
        assert_eq!(data, [0, 1, 2, 255]);
        assert_eq!(parsed.body_text(0).unwrap().trim(), "Combinado, até amanhã.");
    }

    #[test]
    fn imagem_embutida_vira_parte_cid() {
        let png = base64::engine::general_purpose::STANDARD.encode([0x89, b'P', b'N', b'G', 1, 2, 3]);
        let img = format!("<img src=\"data:image/png;base64,{png}\" width=\"40\">");
        let mut o = out("ana@x.com");
        // A mesma imagem duas vezes (assinatura e corpo) e uma `data:` que não é imagem aceita.
        o.html = Some(format!("<div>Oi</div>{img}<div>--</div>{img}<img src=\"data:image/svg+xml;base64,AAAA\">"));
        let raw = build(&acc(), &o, None).unwrap().formatted();
        let text = String::from_utf8_lossy(&raw);
        assert!(text.contains("multipart/alternative") && text.contains("multipart/related"), "{text}");
        assert!(!text.contains("multipart/mixed"), "{text}");
        assert_eq!(text.matches("Content-ID: <img1.").count(), 1, "{text}");
        let parsed = mail_parser::MessageParser::default().parse(&raw).unwrap();
        let html = parsed.body_html(0).unwrap();
        assert_eq!(html.matches("src=\"cid:img1.").count(), 2, "{html}");
        assert!(!html.contains("data:image/png"), "{html}");
        assert!(html.contains("data:image/svg+xml;base64,AAAA"), "{html}");
        assert_eq!(parsed.body_text(0).unwrap().trim(), "Combinado, até amanhã.");
        // A imagem do corpo não aparece como anexo; com anexo de verdade, tudo vai dentro do mixed.
        assert!(listed(&raw).is_empty());
        o.attachments = vec![att("a.pdf", "application/pdf", b"%PDF")];
        let raw = build(&acc(), &o, None).unwrap().formatted();
        let text = String::from_utf8_lossy(&raw);
        assert!(text.contains("multipart/mixed") && text.contains("multipart/related"), "{text}");
        let l = listed(&raw);
        assert_eq!(l.len(), 1, "{l:?}");
        assert_eq!(l[0].name, "a.pdf");
    }

    #[test]
    fn imagens_embutidas_contam_no_limite() {
        let big = base64::engine::general_purpose::STANDARD.encode(vec![7u8; MAX_ATTACHMENTS_BYTES / 2 + 1]);
        let mut o = out("ana@x.com");
        o.html = Some(format!("<img src=\"data:image/png;base64,{big}\">"));
        o.attachments = vec![att("b.bin", "", &vec![0u8; MAX_ATTACHMENTS_BYTES / 2 + 1])];
        assert!(matches!(build(&acc(), &o, None), Err(Error::Invalid(_))));
    }

    #[test]
    fn html_vira_multipart_alternative_com_texto_e_html() {
        let mut o = out("ana@x.com");
        o.body = "Olá, *Ana*".into();
        o.html = Some("<p>Olá, <b>Ana</b></p>".into());
        let raw = build(&acc(), &o, None).unwrap().formatted();
        assert!(String::from_utf8_lossy(&raw).contains("multipart/alternative"));
        let parsed = mail_parser::MessageParser::default().parse(&raw).unwrap();
        assert_eq!(parsed.body_text(0).unwrap().trim(), "Olá, *Ana*");
        assert_eq!(parsed.body_html(0).unwrap().trim(), "<p>Olá, <b>Ana</b></p>");
        // Com anexo: mixed contendo o alternative.
        o.attachments = vec![att("a.pdf", "application/pdf", b"%PDF")];
        let raw = build(&acc(), &o, None).unwrap().formatted();
        let text = String::from_utf8_lossy(&raw);
        assert!(text.contains("multipart/mixed") && text.contains("multipart/alternative"), "{text}");
        let parsed = mail_parser::MessageParser::default().parse(&raw).unwrap();
        assert_eq!(parsed.body_html(0).unwrap().trim(), "<p>Olá, <b>Ana</b></p>");
        assert_eq!(listed(&raw).len(), 1);
        // HTML em branco = texto simples.
        o.html = Some("  ".into());
        o.attachments.clear();
        assert!(!String::from_utf8_lossy(&build(&acc(), &o, None).unwrap().formatted()).contains("multipart"));
    }

    #[test]
    fn anexos_acima_do_limite_ou_corrompidos_falham() {
        let mut o = out("ana@x.com");
        o.attachments = vec![att("a.bin", "", &vec![0u8; MAX_ATTACHMENTS_BYTES / 2 + 1]), att("b.bin", "", &vec![0u8; MAX_ATTACHMENTS_BYTES / 2 + 1])];
        assert!(matches!(build(&acc(), &o, None), Err(Error::Invalid(m)) if m.contains("25 MB")));
        o.attachments = vec![OutAttachment { name: "a".into(), mime: "".into(), data: "***".into() }];
        assert!(matches!(build(&acc(), &o, None), Err(Error::Invalid(_))));
    }

    #[test]
    fn importancia_alta_baixa_e_normal_nos_cabecalhos() {
        let raw = |imp: Option<&str>| {
            let mut o = out("ana@x.com");
            o.importance = imp.map(str::to_string);
            String::from_utf8(build(&acc(), &o, None).unwrap().formatted()).unwrap()
        };
        let high = raw(Some("high"));
        assert!(high.contains("Importance: high") && high.contains("X-Priority: 1"), "{high}");
        let low = raw(Some("low"));
        assert!(low.contains("Importance: low") && low.contains("X-Priority: 5"), "{low}");
        for n in [raw(None), raw(Some("normal")), raw(Some(""))] {
            assert!(!n.contains("Importance:") && !n.contains("X-Priority:"), "{n}");
        }
        // Volta pelo parser da sincronização.
        let parsed = mail_parser::MessageParser::default().parse(high.as_bytes()).unwrap();
        assert_eq!(crate::imap_sync::importance_of(&parsed), 1);
        let parsed = mail_parser::MessageParser::default().parse(low.as_bytes()).unwrap();
        assert_eq!(crate::imap_sync::importance_of(&parsed), -1);
    }

    #[test]
    fn smtp_padrao_vem_do_imap() {
        let s = acc().smtp();
        assert_eq!((s.host.as_str(), s.port), ("smtp.exemplo.com", 465));
    }

    #[test]
    fn alias_vira_o_remetente_e_so_vale_se_cadastrado() {
        let mut o = out("ana@x.com");
        o.from = Some("Vendas <vendas@exemplo.com>".into());
        let raw = String::from_utf8(build(&acc(), &o, None).unwrap().formatted()).unwrap();
        assert!(raw.contains("From: Vendas <vendas@exemplo.com>") || raw.contains("From: \"Vendas\" <vendas@exemplo.com>"), "{raw}");
        assert!(from_allowed("eu@exemplo.com", "vendas@exemplo.com\nOutro <o@x.com>", "Vendas <VENDAS@exemplo.com>"));
        assert!(from_allowed("eu@exemplo.com", "", "eu@exemplo.com"));
        assert!(!from_allowed("eu@exemplo.com", "vendas@exemplo.com", "outro@exemplo.com"));
    }

    #[test]
    fn encaminhamento_por_regra_leva_os_cabecalhos_de_antilaco() {
        let mut o = out("chefe@y.com");
        o.subject = "Enc: Boleto".into();
        let raw = |auto| String::from_utf8(build_with(&acc(), &o, None, auto).unwrap().formatted()).unwrap();
        let fwd = raw(Auto::Forward);
        assert!(fwd.contains("Auto-Submitted: auto-forwarded") && fwd.contains("X-Posta-Forwarded: 1"), "{fwd}");
        assert_eq!(crate::forward::blocked(fwd.as_bytes(), "ana@x.com", &["eu@exemplo.com".into()], "chefe@y.com"), Some(crate::forward::Skip::AlreadyForwarded));
        // Mensagem comum e resposta de férias seguem como antes.
        assert!(!raw(Auto::No).contains("Auto-Submitted") && !raw(Auto::No).contains("X-Posta-Forwarded"));
        let vac = raw(Auto::Reply);
        assert!(vac.contains("Auto-Submitted: auto-replied") && !vac.contains("X-Posta-Forwarded"));
    }
}
