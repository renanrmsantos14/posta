//! "Encaminhar como anexo": a mensagem original inteira (cabeçalhos, corpo e anexos) vira um `.eml` anexado.
//!
//! A RFC 2046 só admite `7bit`, `8bit` e `binary` em `message/rfc822` (base64 e quoted-printable são proibidos).
//! Por isso a montagem aqui é por faixas: a mensagem que cabe em 7 bits (ASCII, sem NUL, linhas de até 998)
//! sai como `message/rfc822` + `7bit`, que Outlook, Gmail, Thunderbird e Apple Mail abrem como mensagem anexada;
//! a que não cabe (8bit puro, linha longa) sai como `application/octet-stream` + base64 com o mesmo nome `.eml`,
//! que todos tratam como arquivo `.eml` e abrem pelo programa de email.

use base64::Engine;
use lettre::message::header::{ContentTransferEncoding, ContentType};
use lettre::message::{Attachment, Body, SinglePart};

use crate::attachments::safe_name;
use crate::send::{OutAttachment, MAX_ATTACHMENTS_BYTES};
use crate::{Error, Result};

pub const EML_MIME: &str = "message/rfc822";
/// Limite de bytes do assunto no nome do arquivo (sobra para o `.eml` e o sufixo ` (2)` dentro dos 255 dos sistemas de arquivos).
const NAME_BYTES: usize = 150;
/// Maior linha que o SMTP aceita (RFC 5322, sem o CRLF).
const MAX_LINE: usize = 998;

/// Nome do arquivo para o assunto: sem separador de caminho nem caractere proibido, nunca vazio, sempre `.eml`.
pub fn eml_name(subject: &str) -> String {
    let mut title = String::new();
    for c in subject.trim().chars() {
        let c = if c == '/' || c == '\\' { '_' } else { c };
        if title.len() + c.len_utf8() > NAME_BYTES {
            break;
        }
        title.push(c);
    }
    let name = safe_name(&format!("{title}.eml"));
    // `safe_name` tira o ponto das pontas: assunto vazio ou só pontos vira "eml".
    if name.eq_ignore_ascii_case("eml") || name.eq_ignore_ascii_case(".eml") || !name.to_lowercase().ends_with(".eml") {
        "mensagem.eml".into()
    } else {
        name
    }
}

/// Acrescenta " (2)", " (3)"… antes do `.eml` até o nome ficar único entre os já usados (sem distinguir maiúsculas).
fn unique(name: String, used: &mut Vec<String>) -> String {
    let key = |s: &str| s.to_lowercase();
    let mut out = name.clone();
    let mut n = 2;
    while used.iter().any(|u| *u == key(&out)) {
        let stem = name.strip_suffix(".eml").unwrap_or(&name);
        out = format!("{stem} ({n}).eml");
        n += 1;
    }
    used.push(key(&out));
    out
}

/// Anexos `.eml` prontos para o Composer, na ordem de `msgs` (assunto, bytes brutos da mensagem).
/// Recusa quando o total passa do limite de anexos, dizendo o tamanho.
pub fn attachments(msgs: Vec<(String, Vec<u8>)>) -> Result<Vec<OutAttachment>> {
    let total: usize = msgs.iter().map(|(_, r)| r.len()).sum();
    if total > MAX_ATTACHMENTS_BYTES {
        return Err(Error::Invalid(format!(
            "{} é maior que o limite de {} MB para anexos. Encaminhe menos mensagens de uma vez.",
            if msgs.len() == 1 { "A mensagem" } else { "As mensagens juntas" },
            MAX_ATTACHMENTS_BYTES / 1024 / 1024
        )));
    }
    let mut used = Vec::new();
    Ok(msgs
        .into_iter()
        .map(|(subject, raw)| OutAttachment {
            name: unique(eml_name(&subject), &mut used),
            mime: EML_MIME.into(),
            data: base64::engine::general_purpose::STANDARD.encode(raw),
        })
        .collect())
}

/// Cabe em `7bit`: só ASCII, sem NUL, linhas de até 998 bytes.
fn fits_7bit(data: &[u8]) -> bool {
    data.is_ascii() && !data.contains(&0) && data.split(|b| *b == b'\n').all(|l| l.strip_suffix(b"\r").unwrap_or(l).len() <= MAX_LINE)
}

/// Fins de linha em CRLF (o IMAP já entrega assim; mensagens de outra origem podem vir só com LF).
fn crlf(data: Vec<u8>) -> Vec<u8> {
    let bare = data.iter().enumerate().any(|(i, b)| *b == b'\n' && (i == 0 || data[i - 1] != b'\r'));
    if !bare {
        return data;
    }
    let mut out = Vec::with_capacity(data.len() + 64);
    for (i, b) in data.iter().enumerate() {
        if *b == b'\n' && (i == 0 || data[i - 1] != b'\r') {
            out.push(b'\r');
        }
        out.push(*b);
    }
    out
}

/// Parte MIME de um anexo `message/rfc822` (ver o aviso do módulo sobre as duas faixas).
pub(crate) fn part(name: &str, data: Vec<u8>) -> SinglePart {
    let att = Attachment::new(safe_name(name));
    if fits_7bit(&data) {
        let ct = ContentType::parse(EML_MIME).expect("tipo fixo válido");
        return att.body(Body::dangerous_pre_encoded(crlf(data), ContentTransferEncoding::SevenBit), ct);
    }
    att.body(data, ContentType::parse("application/octet-stream").expect("tipo fixo válido"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nome_seguro_e_nunca_vazio() {
        assert_eq!(eml_name("Orçamento 2026"), "Orçamento 2026.eml");
        assert_eq!(eml_name("Re: a/b\\c?"), "Re_ a_b_c_.eml");
        assert_eq!(eml_name(""), "mensagem.eml");
        assert_eq!(eml_name("   "), "mensagem.eml");
        assert_eq!(eml_name("..."), "mensagem.eml");
        assert_eq!(eml_name("fim."), "fim..eml");
        let longo = eml_name(&"ç".repeat(300));
        assert!(longo.len() <= NAME_BYTES + 4 && longo.ends_with(".eml"));
    }

    #[test]
    fn mesmo_assunto_gera_nomes_distintos() {
        let a = attachments(vec![("Oi".into(), b"a".to_vec()), ("oi".into(), b"b".to_vec()), ("Oi".into(), b"c".to_vec()), (String::new(), b"d".to_vec())]).unwrap();
        let nomes: Vec<_> = a.iter().map(|x| x.name.as_str()).collect();
        assert_eq!(nomes, ["Oi.eml", "oi (2).eml", "Oi (3).eml", "mensagem.eml"]);
        assert!(a.iter().all(|x| x.mime == EML_MIME));
    }

    #[test]
    fn recusa_acima_do_limite_com_mensagem_clara() {
        let big = vec![b'x'; MAX_ATTACHMENTS_BYTES + 1];
        let e = attachments(vec![("g".into(), big)]).unwrap_err().to_string();
        assert!(e.contains("25 MB"), "{e}");
    }

    #[test]
    fn faixa_7bit() {
        assert!(fits_7bit(b"Subject: a\r\n\r\ncorpo\r\n"));
        assert!(fits_7bit(b"a\nb\n"));
        assert!(!fits_7bit("Subject: ç\r\n".as_bytes()));
        assert!(!fits_7bit(&[b'a'; 999]));
        assert!(fits_7bit(&[b'a'; 998]));
        assert!(!fits_7bit(b"a\0b"));
    }

    #[test]
    fn crlf_so_converte_lf_solto() {
        assert_eq!(crlf(b"a\nb\r\nc\n".to_vec()), b"a\r\nb\r\nc\r\n");
        assert_eq!(crlf(b"a\r\nb\r\n".to_vec()), b"a\r\nb\r\n");
    }
}
