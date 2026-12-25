//! "Encaminhar como anexo": ida e volta do `.eml` pela montagem MIME (send.rs) e pelo parser (mail_parser).
use mail_core::attachments::extract;
use mail_core::eml_attach;
use mail_core::send::{build, Outgoing};
use mail_core::{imap_sync, Attachment, AuthMode, ImapAccount, Security, Store};
use mail_parser::MessageParser;

/// Anexos listados como o app os mostra (pelo parse e pelo store), sem depender de API interna.
fn list(raw: &[u8]) -> Vec<Attachment> {
    let mut store = Store::open_in_memory().unwrap();
    let message = imap_sync::parse(1, raw, false, false, 0, "eu@exemplo.com");
    let id = store.insert_messages("a", "INBOX", &[message]).unwrap()[0];
    store.get(id).unwrap().unwrap().attachments
}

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

fn outgoing(subject: &str, attachments: Vec<mail_core::OutAttachment>) -> Outgoing {
    Outgoing { to: "ana@x.com".into(), subject: subject.into(), body: String::new(), html: None, cc: String::new(), bcc: String::new(), attachments, from: None, importance: None }
}

/// Mensagem original em ASCII (como chega por SMTP): texto + HTML, um PDF e um `.eml` dentro.
fn original_ascii() -> Vec<u8> {
    let inner = "From: Zé <ze@x.com>\r\nSubject: Interna\r\nDate: Mon, 1 Dec 2025 09:00:00 -0300\r\nMessage-ID: <i@x>\r\n\r\ncorpo interno\r\n";
    let inner_b64 = {
        use base64::Engine;
        base64::engine::general_purpose::STANDARD.encode(inner)
    };
    let pdf_b64 = {
        use base64::Engine;
        base64::engine::general_purpose::STANDARD.encode(b"%PDF-1.4 conteudo")
    };
    format!(
        "From: Bia Souza <bia@x.com>\r\nTo: eu@exemplo.com\r\nSubject: =?UTF-8?B?T3LDp2FtZW50byAyMDI2?=\r\nDate: Tue, 2 Dec 2025 10:30:00 -0300\r\nMessage-ID: <orig@x>\r\nMIME-Version: 1.0\r\n\
Content-Type: multipart/mixed; boundary=\"BMIX\"\r\n\r\n\
--BMIX\r\nContent-Type: multipart/alternative; boundary=\"BALT\"\r\n\r\n\
--BALT\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nSegue o orcamento.\r\n\
--BALT\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Segue o <b>orcamento</b>.</p>\r\n\
--BALT--\r\n\
--BMIX\r\nContent-Type: application/pdf; name=\"o.pdf\"\r\nContent-Disposition: attachment; filename=\"o.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\n{pdf_b64}\r\n\
--BMIX\r\nContent-Type: message/rfc822; name=\"interna.eml\"\r\nContent-Disposition: attachment; filename=\"interna.eml\"\r\nContent-Transfer-Encoding: base64\r\n\r\n{inner_b64}\r\n\
--BMIX--\r\n"
    )
    .into_bytes()
}

/// Mensagem com 8 bits crus no corpo (8BITMIME): não cabe em `7bit`.
fn original_8bit() -> Vec<u8> {
    "From: Ana <ana@x.com>\r\nSubject: Ação\r\nDate: Tue, 2 Dec 2025 10:30:00 -0300\r\nMessage-ID: <o8@x>\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\nOlá, até amanhã.\r\n"
        .as_bytes()
        .to_vec()
}

fn forward(msgs: Vec<(String, Vec<u8>)>) -> Vec<u8> {
    let atts = eml_attach::attachments(msgs).unwrap();
    let out = outgoing("Enc: Orçamento 2026", atts);
    build(&acc(), &out, None).unwrap().formatted()
}

#[test]
fn ida_e_volta_ascii_preserva_remetente_data_corpo_e_anexos() {
    let orig = original_ascii();
    let raw = forward(vec![("Orçamento 2026".into(), orig.clone())]);
    let text = String::from_utf8_lossy(&raw);
    // RFC 2046: message/rfc822 em 7bit, sem base64 nem quoted-printable.
    assert!(text.contains("Content-Type: message/rfc822"), "{text}");
    assert!(text.contains("Content-Transfer-Encoding: 7bit"), "{text}");
    assert!(text.contains("filename=\"Orçamento 2026.eml\"") || text.contains("filename*"), "{text}");

    let outer = MessageParser::default().parse(&raw).unwrap();
    assert_eq!(outer.subject(), Some("Enc: Orçamento 2026"));
    let l = list(&raw);
    assert_eq!(l.len(), 1, "{l:?}");
    assert_eq!(l[0].name, "Orçamento 2026.eml");
    assert_eq!(l[0].mime, "message/rfc822");

    let (_, data) = extract(&raw, 0).unwrap();
    assert_eq!(data, orig, "o .eml anexado não é byte a byte o original");

    let inner = MessageParser::default().parse(&data).unwrap();
    assert_eq!(inner.from().and_then(|a| a.first()).and_then(|a| a.address()), Some("bia@x.com"));
    assert_eq!(inner.from().and_then(|a| a.first()).and_then(|a| a.name()), Some("Bia Souza"));
    assert_eq!(inner.subject(), Some("Orçamento 2026"));
    assert_eq!(inner.date().map(|d| d.to_timestamp()), outer_date(&orig));
    assert_eq!(inner.body_text(0).unwrap().trim(), "Segue o orcamento.");
    assert!(inner.body_html(0).unwrap().contains("<b>orcamento</b>"));
    let atts = list(&data);
    let nomes: Vec<_> = atts.iter().map(|a| a.name.as_str()).collect();
    assert_eq!(nomes, ["o.pdf", "interna.eml"], "anexos originais (inclusive o .eml dentro) devem sobreviver");
    let (_, pdf) = extract(&data, 0).unwrap();
    assert_eq!(pdf, b"%PDF-1.4 conteudo");
}

fn outer_date(orig: &[u8]) -> Option<i64> {
    MessageParser::default().parse(orig).unwrap().date().map(|d| d.to_timestamp())
}

#[test]
fn ida_e_volta_com_8bit_cai_para_octet_stream_com_o_mesmo_eml() {
    let orig = original_8bit();
    let raw = forward(vec![("Ação".into(), orig.clone())]);
    let text = String::from_utf8_lossy(&raw);
    assert!(!text.contains("message/rfc822"), "8bit cru não pode ir como message/rfc822: {text}");
    let (att, data) = extract(&raw, 0).unwrap();
    assert_eq!(att.name, "Ação.eml");
    assert_eq!(att.mime, "application/octet-stream");
    assert_eq!(data, orig);
}

#[test]
fn tres_mensagens_com_mesmo_assunto_viram_tres_anexos_distintos() {
    let raw = forward(vec![("Oi".into(), original_ascii()), ("Oi".into(), original_8bit()), ("Oi".into(), original_ascii())]);
    let outer = MessageParser::default().parse(&raw).unwrap();
    let l = list(&raw);
    let nomes: Vec<_> = l.iter().map(|a| a.name.as_str()).collect();
    assert_eq!(nomes, ["Oi.eml", "Oi (2).eml", "Oi (3).eml"]);
}

#[test]
fn lf_solto_vira_crlf_e_linha_gigante_cai_para_octet_stream() {
    let raw = forward(vec![("a".into(), b"From: a@x.com\nSubject: s\n\ncorpo\n".to_vec())]);
    let (_, data) = extract(&raw, 0).unwrap();
    assert_eq!(data, b"From: a@x.com\r\nSubject: s\r\n\r\ncorpo\r\n");
    let mut longa = b"Subject: s\r\n\r\n".to_vec();
    longa.extend(std::iter::repeat(b'x').take(2000));
    let raw = forward(vec![("b".into(), longa.clone())]);
    let (att, data) = extract(&raw, 0).unwrap();
    assert_eq!((att.mime.as_str(), data), ("application/octet-stream", longa));
}
