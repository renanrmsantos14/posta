//! Radar de contas: acha boletos (linha digitável) e Pix copia e cola nos e-mails e nos PDFs anexados,
//! com valor e vencimento, e guarda numa lista local de contas a pagar (`contas_detectadas`).
//! Só entra o que tem código validado (dígitos verificadores ou CRC): sem código, não é conta.

pub mod boleto;
pub mod cash;
pub mod date;
pub mod db;
pub mod pdf;
pub mod pix;

use date::Ymd;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// Boleto de cobrança (47 dígitos).
    Boleto,
    /// Conta de consumo, tributo ou convênio (48 dígitos).
    Convenio,
    /// Só Pix copia e cola.
    Pix,
}

impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Boleto => "boleto",
            Kind::Convenio => "convenio",
            Kind::Pix => "pix",
        }
    }

    pub fn parse(s: &str) -> Kind {
        match s {
            "boleto" => Kind::Boleto,
            "convenio" => Kind::Convenio,
            _ => Kind::Pix,
        }
    }
}

/// Uma conta achada numa mensagem.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    pub kind: Kind,
    /// Linha digitável (só dígitos) ou payload Pix: é o que se copia para pagar e o que identifica a conta.
    pub code: String,
    /// Pix copia e cola da mesma conta, quando o boleto traz os dois (boleto híbrido).
    pub pix: Option<String>,
    /// Centavos.
    pub amount: Option<i64>,
    pub due: Option<Ymd>,
    /// Beneficiário escrito no documento (campo 59 do Pix ou "Beneficiário:" no texto). É o que o remetente
    /// declara: a UI pede para conferir no app do banco.
    pub payee: Option<String>,
    /// Código do banco emissor (boleto bancário).
    pub bank: Option<String>,
}

const DUE_KEYS: [&str; 8] = ["data de vencimento", "vencimento", "vence em", "vence", "pagavel ate", "pagar ate", "data limite", "valido ate"];
const AMOUNT_KEYS: [&str; 7] = ["valor do documento", "valor cobrado", "total a pagar", "valor a pagar", "valor total", "valor", "total"];
const PAYEE_KEYS: [&str; 3] = ["beneficiario", "cedente", "favorecido"];

/// Linhas já sem acento e em minúsculas, para os rótulos.
fn plain_lines(text: &str) -> Vec<(String, &str)> {
    text.lines().map(|l| (crate::search::plain(l), l)).filter(|(p, _)| !p.trim().is_empty()).collect()
}

/// Valor e data escritos logo depois do rótulo (na mesma linha ou na seguinte, como nas tabelas dos PDFs).
fn after_key<'a, T>(lines: &'a [(String, &str)], keys: &[&str], mut parse: impl FnMut(&str) -> Option<T>) -> Option<T> {
    for key in keys {
        for (i, (p, _)) in lines.iter().enumerate() {
            let Some(at) = p.find(key) else { continue };
            let rest = &p[at + key.len()..];
            if let Some(v) = parse(rest) {
                return Some(v);
            }
            if rest.trim_matches(|c: char| c == ':' || c.is_whitespace()).is_empty() {
                if let Some(v) = lines.get(i + 1).and_then(|(n, _)| parse(n)) {
                    return Some(v);
                }
            }
        }
    }
    None
}

/// Primeira data do trecho (até 40 caracteres de distância do rótulo).
fn first_date(s: &str) -> Option<Ymd> {
    let s: String = s.chars().take(48).collect();
    (0..s.len()).filter(|&i| s.is_char_boundary(i)).find_map(|i| {
        let before_digit = i > 0 && s.as_bytes()[i - 1].is_ascii_digit();
        if before_digit || !s.as_bytes()[i].is_ascii_digit() {
            return None;
        }
        date::parse_at(&s[i..]).map(|(d, _)| d)
    })
}

/// "R$ 1.284,90", "1284,90" ou "R$1.284" em centavos. Exige vírgula decimal ou "R$" antes.
pub fn parse_brl(s: &str) -> Option<i64> {
    let s: String = s.chars().take(48).collect();
    let (start, need_comma) = match s.find("r$") {
        Some(p) => (p + 2, false),
        None => (0, true),
    };
    let t = s[start..].trim_start_matches(|c: char| c == ':' || c.is_whitespace());
    let num: String = t.chars().take_while(|c| c.is_ascii_digit() || *c == '.' || *c == ',').collect();
    let num = num.trim_end_matches(['.', ',']);
    if num.is_empty() || !num.starts_with(|c: char| c.is_ascii_digit()) {
        return None;
    }
    let (int, frac) = match num.rsplit_once(',') {
        Some((i, f)) if f.len() == 2 => (i, f),
        Some(_) => return None,
        None if need_comma => return None,
        None => (num, "00"),
    };
    // Milhar com ponto: grupos de 3 depois do primeiro.
    let groups: Vec<&str> = int.split('.').collect();
    if groups.len() > 1 && (groups[0].is_empty() || groups[0].len() > 3 || groups[1..].iter().any(|g| g.len() != 3)) {
        return None;
    }
    let reais: i64 = groups.concat().parse().ok()?;
    let c = reais.checked_mul(100)? + frac.parse::<i64>().ok()?;
    (c > 0).then_some(c)
}

fn payee_of(lines: &[(String, &str)]) -> Option<String> {
    for key in PAYEE_KEYS {
        for (i, (p, orig)) in lines.iter().enumerate() {
            let Some(after) = p.trim_start().strip_prefix(key) else { continue };
            // Mesmo comprimento de bytes não é garantido entre `plain` e o original: corta pelo ':' no original.
            let rest = orig.split_once(':').map(|(_, r)| r.trim()).unwrap_or("");
            let rest = if rest.is_empty() && after.trim_matches([':', ' ']).is_empty() {
                lines.get(i + 1).map(|(_, n)| n.trim()).unwrap_or("")
            } else {
                rest
            };
            let name: String = rest.split(['|', '\t']).next().unwrap_or("").trim().chars().take(60).collect();
            if name.chars().any(char::is_alphabetic) {
                return Some(name);
            }
        }
    }
    None
}

/// Contas num texto (corpo do e-mail ou texto do PDF). `ref_day`: dia do e-mail, para o fator de vencimento.
pub fn scan_text(text: &str, ref_day: i64) -> Vec<Found> {
    // Caminho quente (toda mensagem sincronizada): sem dígitos para uma linha (47/48) ou um Pix, nem procura.
    if text.bytes().filter(u8::is_ascii_digit).count() < 30 {
        return Vec::new();
    }
    let boletos = boleto::find(text, ref_day);
    let pixes = pix::find(text);
    if boletos.is_empty() && pixes.is_empty() {
        return Vec::new();
    }
    let lines = plain_lines(text);
    let text_due = after_key(&lines, &DUE_KEYS, first_date);
    let text_amount = after_key(&lines, &AMOUNT_KEYS, parse_brl);
    let payee = payee_of(&lines);
    let mut out: Vec<Found> = boletos
        .into_iter()
        .map(|b| Found {
            kind: if b.tipo == boleto::Tipo::Bancario { Kind::Boleto } else { Kind::Convenio },
            // O código manda; o texto só completa o que ele não traz.
            amount: b.valor.or(text_amount),
            due: b.vencimento.or(text_due),
            bank: (b.tipo == boleto::Tipo::Bancario).then(|| b.banco.clone()),
            code: b.linha,
            pix: None,
            payee: payee.clone(),
        })
        .collect();
    for p in pixes {
        // Boleto híbrido: o Pix da mesma conta (mesmo valor, ou sem valor e um boleto só) vira o "Copiar Pix" dele.
        let single = out.len() == 1;
        if let Some(b) = out.iter_mut().find(|b| b.kind != Kind::Pix && b.pix.is_none() && (p.valor.is_some_and(|v| Some(v) == b.amount) || (p.valor.is_none() && single))) {
            b.pix = Some(p.payload);
            continue;
        }
        out.push(Found {
            kind: Kind::Pix,
            code: p.payload,
            pix: None,
            amount: p.valor.or(text_amount),
            due: text_due,
            payee: p.recebedor.or_else(|| payee.clone()),
            bank: None,
        });
    }
    out
}

/// Junta o que achou em várias fontes (corpo e PDFs) sem repetir código.
fn merge(into: &mut Vec<Found>, more: Vec<Found>) {
    for f in more {
        if let Some(o) = into.iter_mut().find(|o| o.code == f.code || o.pix.as_deref() == Some(&f.code)) {
            o.amount = o.amount.or(f.amount);
            o.due = o.due.or(f.due);
            o.payee = o.payee.take().or(f.payee);
            o.pix = o.pix.take().or(f.pix);
        } else if let Some(o) = into.iter_mut().find(|o| o.kind == Kind::Pix && f.pix.as_deref() == Some(o.code.as_str())) {
            // O corpo só tinha o Pix e o anexo traz o boleto híbrido com esse Pix: é a mesma conta, vira o boleto.
            let mut b = f;
            b.amount = b.amount.or(o.amount);
            b.due = b.due.or(o.due);
            b.payee = b.payee.or(o.payee.take());
            *o = b;
        } else {
            into.push(f);
        }
    }
}

fn is_pdf(p: &mail_parser::MessagePart) -> bool {
    let ct = p.content_type();
    let mime_pdf = ct.is_some_and(|c| c.ctype().eq_ignore_ascii_case("application") && c.subtype().is_some_and(|s| s.eq_ignore_ascii_case("pdf")));
    mime_pdf || p.attachment_name().is_some_and(|n| n.to_ascii_lowercase().ends_with(".pdf"))
}

/// Contas de uma mensagem: corpo em texto, texto do HTML e cada PDF anexado (até 3, cada um até `pdf::MAX_PDF`).
pub fn scan_message(msg: &mail_parser::Message, body_text: &str, date: i64) -> Vec<Found> {
    let ref_day = date::sp_day(date);
    let mut out = scan_text(body_text, ref_day);
    // Quando o corpo de texto é a versão "plana" de um HTML rico, a linha digitável às vezes só existe no HTML.
    // Mensagem só com HTML: `body_text` já é esse HTML convertido, não converte de novo.
    let text_is_html = msg.text_body().next().is_some_and(|p| matches!(p.kind(), mail_parser::PartKind::Html));
    if let Some(html) = msg.body_html(0).filter(|_| !text_is_html) {
        merge(&mut out, scan_text(&mail_parser::html_to_text(&html), ref_day));
    }
    for p in msg.attachments().filter(|p| is_pdf(p)).take(3) {
        let bytes = p.decoded();
        if bytes.len() <= pdf::MAX_PDF {
            merge(&mut out, scan_text(&pdf::text(&bytes), ref_day));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::radar::boleto::tests::gerar_bancario;
    use crate::radar::pix::tests::gerar as gerar_pix;

    fn day(y: i64, m: i64, d: i64) -> i64 {
        date::days_from_civil(y, m, d)
    }

    #[test]
    fn valores_brasileiros() {
        assert_eq!(parse_brl("r$ 1.284,90"), Some(128_490));
        assert_eq!(parse_brl(": r$1.284"), Some(128_400));
        assert_eq!(parse_brl(" 89,90 "), Some(8_990));
        assert_eq!(parse_brl(" 1.234.567,89"), Some(123_456_789));
        assert_eq!(parse_brl(" 12"), None, "sem vírgula nem R$ não é dinheiro");
        assert_eq!(parse_brl(" r$ 1.28,90"), None);
        assert_eq!(parse_brl(" r$ 0,00"), None);
    }

    #[test]
    fn fatura_em_texto_com_pix_e_rotulos_em_linhas_separadas() {
        let p = gerar_pix("", "Fibra Exemplo Ltda", "SAO PAULO");
        let texto = format!("Sua fatura chegou!\nValor total\nR$ 99,90\nVencimento\n10/12/2026\nPix copia e cola:\n{p}\n");
        let f = scan_text(&texto, day(2026, 11, 30));
        assert_eq!(f.len(), 1);
        assert_eq!(f[0].kind, Kind::Pix);
        assert_eq!(f[0].amount, Some(9_990));
        assert_eq!(f[0].due, Some(Ymd { y: 2026, m: 12, d: 10 }));
        assert_eq!(f[0].payee.as_deref(), Some("Fibra Exemplo Ltda"));
    }

    #[test]
    fn boleto_hibrido_vira_uma_conta_com_pix() {
        let l = gerar_bancario("237", 1651, 45_000, "0000000000000000000054321");
        let p = gerar_pix("450.00", "Escola Exemplo", "RECIFE");
        let texto = format!("Beneficiário: Escola Exemplo (fictícia)\nLinha digitável: {l}\nOu pague com Pix: {p}");
        let f = scan_text(&texto, day(2026, 11, 30));
        assert_eq!(f.len(), 1);
        assert_eq!(f[0].kind, Kind::Boleto);
        assert_eq!(f[0].pix.as_deref(), Some(p.as_str()));
        assert_eq!(f[0].payee.as_deref(), Some("Escola Exemplo (fictícia)"));
        assert_eq!(f[0].bank.as_deref(), Some("237"));
    }

    #[test]
    fn pix_do_corpo_e_boleto_hibrido_do_anexo_viram_uma_conta() {
        let l = gerar_bancario("237", 1651, 45_000, "0000000000000000000054321");
        let p = gerar_pix("450.00", "Escola Exemplo", "RECIFE");
        let mut out = scan_text(&format!("Pague com Pix: {p}"), day(2026, 11, 30));
        merge(&mut out, scan_text(&format!("Linha digitável: {l}\nPix: {p}"), day(2026, 11, 30)));
        assert_eq!(out.len(), 1, "{out:?}");
        assert_eq!((out[0].kind, out[0].pix.as_deref()), (Kind::Boleto, Some(p.as_str())));
    }

    #[test]
    fn o_codigo_manda_sobre_o_texto() {
        // O texto diz outro valor e outra data; o boleto traz os seus.
        let l = gerar_bancario("001", 1651, 10_000, "0000000000000000000000001");
        let f = scan_text(&format!("Valor: R$ 999,99\nVencimento: 01/01/2027\n{l}"), day(2026, 11, 30));
        assert_eq!((f[0].amount, f[0].due), (Some(10_000), Some(Ymd { y: 2026, m: 12, d: 5 })));
    }

    #[test]
    fn email_sem_codigo_nao_vira_conta() {
        assert!(scan_text("Sua fatura de R$ 120,00 vence em 05/12/2026. Acesse o app.", 0).is_empty());
    }

    #[test]
    fn mensagem_com_pdf_do_chromium() {
        // E-mail FICTÍCIO sem a linha no corpo; ela só está no PDF anexado (impresso pelo Chromium).
        let pdf = include_bytes!("../../tests/fixtures/radar/boleto-chromium.pdf");
        let raw = eml_com_pdf("Segue o boleto do condomínio em anexo.", pdf);
        let msg = mail_parser::MessageParser::default().parse(&raw).unwrap();
        let f = scan_message(&msg, "Segue o boleto do condomínio em anexo.", 1_796_000_000);
        assert_eq!(f.len(), 1, "{f:?}");
        assert_eq!(f[0].code, "34191090080001234567489012345677916510000128490");
        assert_eq!(f[0].amount, Some(128_490));
        assert_eq!(f[0].due, Some(Ymd { y: 2026, m: 12, d: 5 }));
        assert_eq!(f[0].payee.as_deref(), Some("Condomínio Exemplo (fictício)"));
    }

    #[test]
    fn codigos_ficticios_do_mock_sao_validos() {
        // Os mesmos de apps/client/src/mock.ts: se a UI de demonstração mostra, o núcleo precisa aceitar.
        let hoje = date::days_from_civil(2026, 11, 30);
        let condominio = boleto::parse("34191090080001234567489012345677916510000099860", hoje).unwrap();
        assert_eq!((condominio.valor, condominio.banco.as_str()), (Some(99_860), "341"));
        let escola = boleto::parse("23790000090000000000000000543215116610000045000", hoje).unwrap();
        assert_eq!(escola.valor, Some(45_000));
        let energia = boleto::parse("836400000011864000012020612010000000000123450009", hoje).unwrap();
        assert_eq!(energia.valor, Some(18_640));
        let fibra = pix::parse("00020126580014br.gov.bcb.pix01361b2c3d4e-0000-4000-8000-000000000001520400005303986540599.905802BR5918Fibra Exemplo Ltda6009SAO PAULO62070503***6304B5E7").unwrap();
        assert_eq!(fibra.valor, Some(9_990));
        let pix_escola = pix::parse("00020126580014br.gov.bcb.pix01361b2c3d4e-0000-4000-8000-0000000000025204000053039865406450.005802BR5914Escola Exemplo6006RECIFE62070503***6304F072").unwrap();
        assert_eq!(pix_escola.valor, Some(45_000));
        // A faixa do mock: 998,60 + 99,90 + 186,40.
        assert_eq!(99_860 + 9_990 + 18_640, 128_490);
    }

    #[test]
    fn mensagem_com_pdf_do_libreoffice() {
        let pdf = include_bytes!("../../tests/fixtures/radar/boleto-libreoffice.pdf");
        let msg_raw = eml_com_pdf("Boleto em anexo.", pdf);
        let msg = mail_parser::MessageParser::default().parse(&msg_raw).unwrap();
        let f = scan_message(&msg, "Boleto em anexo.", 1_796_000_000);
        assert_eq!(f.len(), 1, "{f:?}");
        assert_eq!(f[0].amount, Some(128_490));
    }

    pub(crate) fn eml_com_pdf(corpo: &str, pdf: &[u8]) -> Vec<u8> {
        use base64::Engine;
        let b64 = base64::engine::general_purpose::STANDARD.encode(pdf);
        let lines: Vec<&str> = b64.as_bytes().chunks(76).map(|c| std::str::from_utf8(c).unwrap()).collect();
        format!(
            "From: Condominio Exemplo <cobranca@exemplo.invalid>\r\nTo: renan@exemplo.invalid\r\nSubject: Boleto de dezembro\r\n\
             Message-ID: <boleto-1@exemplo.invalid>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=\"XX\"\r\n\r\n\
             --XX\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n{corpo}\r\n\
             --XX\r\nContent-Type: application/pdf; name=\"boleto.pdf\"\r\nContent-Disposition: attachment; filename=\"boleto.pdf\"\r\n\
             Content-Transfer-Encoding: base64\r\n\r\n{}\r\n--XX--\r\n",
            lines.join("\r\n")
        )
        .into_bytes()
    }
}
