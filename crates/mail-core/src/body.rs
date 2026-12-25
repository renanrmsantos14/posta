//! Corpo de uma mensagem para o leitor e para a busca: todas as partes de texto na ordem, as fotos na posição
//! em que vieram e o `format=flowed` desfeito.

use std::borrow::Cow;

use mail_parser::{Charset, DecodeProblems, MessagePart, MessageRef, PartKind};

use crate::attachments::{self, Embed};

#[derive(Default)]
pub(crate) struct Body {
    pub text: String,
    /// Vazio quando a mensagem só tem texto.
    pub html: String,
}

/// `embed` recebe o que foi embutido e é o mesmo para a mensagem e as internas dela.
pub(crate) fn compose(msg: MessageRef, embed: &mut Embed) -> Body {
    msg.html_body().chain(msg.text_body()).filter(MessagePart::is_text).for_each(|p| embed.needs(&p));
    // `html_body` traz, na ordem de leitura, o HTML, o texto puro que não tem versão HTML e as fotos do meio.
    let mut cid_sources: String = msg.html_body().filter(|p| matches!(p.kind(), PartKind::Html)).filter_map(|p| part_text(&p)).collect();
    cid_sources.make_ascii_lowercase();
    let mut chunks: Vec<String> = Vec::new();
    let mut needs_html = false;
    for p in msg.html_body() {
        match p.kind() {
            PartKind::Html => {
                if let Some(html) = part_text(&p) {
                    // Só o HTML da mensagem tem `cid:` a trocar: num texto puro, `[cid:…]` é texto.
                    chunks.push(attachments::inline_cids(msg, html.into_owned(), embed));
                    needs_html = true;
                }
            }
            PartKind::Text => {
                if let Some(text) = plain_text(&p).filter(|t| !t.trim().is_empty()) {
                    chunks.push(paragraphs(&text));
                }
            }
            // A imagem chamada por `cid:` entra onde o HTML manda (`inline_cids`), não aqui.
            _ if attachments::is_displayable(&p) && !attachments::is_cid_target(&p, &cid_sources) => {
                if let Some(url) = embed.data_url(&p, 1) {
                    let alt = escape(p.attachment_name().unwrap_or("imagem"));
                    chunks.push(format!("<img src=\"{url}\" alt=\"{alt}\">"));
                    needs_html = true;
                }
            }
            _ => {}
        }
    }
    let html = if needs_html { chunks.join("\n") } else { String::new() };
    Body { text: all_text(msg), html }
}

/// Todas as partes de texto, na ordem, separadas por linha em branco; HTML vira texto puro (busca e prévia).
fn all_text(msg: MessageRef) -> String {
    let mut texts: Vec<String> = msg
        .text_body()
        .filter_map(|p| match p.kind() {
            PartKind::Text => plain_text(&p),
            PartKind::Html => part_text(&p).map(|t| mail_parser::html_to_text(&t)),
            _ => None,
        })
        .collect();
    if texts.len() <= 1 {
        // Uma parte só fica como veio, espaço por espaço.
        return texts.pop().unwrap_or_default();
    }
    let texts: Vec<&str> = texts.iter().map(|t| t.trim_matches(['\r', '\n'])).filter(|t| !t.trim().is_empty()).collect();
    texts.join("\n\n")
}

/// Texto de uma parte text/*. Sem `charset` declarado (clientes antigos, 8-bit) e com bytes que não são UTF-8
/// válido, lê como windows-1252 (Latin-1 com os acentos do Windows) em vez de trocar cada byte por U+FFFD.
fn part_text<'a>(p: &MessagePart<'a>) -> Option<Cow<'a, str>> {
    let (text, problems) = p.text_checked()?;
    let declared = p.content_type().and_then(|c| c.attribute("charset")).is_some();
    if declared || !problems.contains(DecodeProblems::MALFORMED_CHARSET) {
        return Some(text);
    }
    Some(Charset::Windows1252.decode(&p.decoded()).into_owned().into())
}

/// `part_text` de uma parte de texto puro, já sem as quebras do `format=flowed`.
fn plain_text(p: &MessagePart) -> Option<String> {
    let text = part_text(p)?;
    let content_type = p.content_type();
    let is = |name: &str, value: &str| content_type.and_then(|c| c.attribute(name)).is_some_and(|v| v.eq_ignore_ascii_case(value));
    Some(if is("format", "flowed") { unflow(&text, is("delsp", "yes")) } else { text.into_owned() })
}

/// Desfaz o `format=flowed` (RFC 3676): linha terminada em espaço continua na seguinte do mesmo nível de citação.
/// Linha em branco e o separador de assinatura (`-- `) sempre encerram o parágrafo.
fn unflow(text: &str, delsp: bool) -> String {
    let mut out: Vec<String> = Vec::new();
    // Parágrafo ainda aberto: (nível de citação, texto).
    let mut open: Option<(usize, String)> = None;
    let quoted = |depth: usize, content: String| match depth {
        0 => content,
        _ if content.is_empty() => ">".repeat(depth),
        _ => format!("{} {content}", ">".repeat(depth)),
    };
    for line in text.split('\n') {
        let line = line.strip_suffix('\r').unwrap_or(line);
        let depth = line.bytes().take_while(|&b| b == b'>').count();
        let rest = &line[depth..];
        // Space-stuffing: um espaço à frente protege linhas que começam com espaço, `>` ou "From ".
        let rest = rest.strip_prefix(' ').unwrap_or(rest);
        let signature = rest == "-- ";
        let flowed = !signature && rest.ends_with(' ');
        let piece = if flowed && delsp { &rest[..rest.len() - 1] } else { rest };
        let mut content = String::new();
        if let Some((open_depth, buffer)) = open.take() {
            if open_depth == depth && !signature && !rest.is_empty() {
                content = buffer;
            } else {
                out.push(quoted(open_depth, buffer));
            }
        }
        content.push_str(piece);
        if flowed {
            open = Some((depth, content));
        } else {
            out.push(quoted(depth, content));
        }
    }
    if let Some((depth, content)) = open {
        out.push(quoted(depth, content));
    }
    out.join(if text.contains("\r\n") { "\r\n" } else { "\n" })
}

/// Texto puro como HTML: um parágrafo por bloco, com as quebras de linha e os espaços preservados.
fn paragraphs(text: &str) -> String {
    text.replace("\r\n", "\n")
        .split("\n\n")
        .filter(|p| !p.trim().is_empty())
        // `<br>` e não `\n`: ao responder, o texto citado sai do HTML, e lá a quebra crua vira espaço.
        .map(|p| format!("<p style=\"white-space:pre-wrap\">{}</p>", escape(p.trim_matches('\n')).replace('\n', "<br>")))
        .collect()
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&#39;")
}

#[cfg(test)]
pub(crate) mod tests {
    use base64::engine::general_purpose::STANDARD as B64;
    use base64::Engine;
    use mail_parser::MessageParser;

    use super::unflow;
    use crate::attachments::{self, Attachment};
    use crate::imap_sync;
    use crate::store::NewMessage;

    const MB: usize = 1024 * 1024;

    pub(crate) fn multipart(kind: &str, boundary: &str, parts: &[String]) -> String {
        let body: String = parts.iter().map(|p| format!("--{boundary}\r\n{p}\r\n")).collect();
        format!("Content-Type: multipart/{kind}; boundary=\"{boundary}\"\r\n\r\n{body}--{boundary}--")
    }

    fn text(subtype: &str, body: &str) -> String {
        format!("Content-Type: text/{subtype}; charset=utf-8\r\n\r\n{body}")
    }

    fn file(mime: &str, headers: &str, data: &[u8]) -> String {
        format!("Content-Type: {mime}\r\n{headers}Content-Transfer-Encoding: base64\r\n\r\n{}", B64.encode(data))
    }

    fn photo(name: &str, size: usize) -> String {
        file("image/jpeg", &format!("Content-Disposition: inline; filename=\"{name}\"\r\n"), &vec![7u8; size])
    }

    pub(crate) fn parsed(part: &str) -> (Vec<u8>, NewMessage) {
        let raw = format!("From: a@exemplo.com\r\nSubject: x\r\nMIME-Version: 1.0\r\n{part}\r\n").into_bytes();
        let message = imap_sync::parse(1, &raw, false, false, 0, "");
        (raw, message)
    }

    /// Todo anexo listado sai inteiro por `extract`; o que tem `part` é mesmo aquela parte da mensagem.
    fn extract_all(raw: &[u8], listed: &[Attachment]) {
        let msg = MessageParser::default().parse(raw).unwrap();
        for a in listed {
            let (got, data) = attachments::extract(raw, a.index).expect("anexo listado existe");
            assert_eq!(&got, a);
            assert_eq!(data.len() as u64, a.size);
            if let Some(part) = a.part {
                assert_eq!(data, msg.part(part).unwrap().decoded().into_owned());
            }
        }
        assert_eq!(attachments::to_outgoing(raw, listed).len(), listed.len());
    }

    fn images(html: &str) -> usize {
        html.matches("<img src=\"data:").count()
    }

    #[test]
    fn foto_acima_do_limite_vira_anexo_com_part() {
        let parts = [text("plain", "antes"), photo("grande.jpg", 2 * MB + 1), text("plain", "depois")];
        let (raw, m) = parsed(&multipart("mixed", "m", &parts));
        assert_eq!(m.body_html, "", "sem foto embutida a mensagem continua só texto");
        assert_eq!(m.body_text, "antes\n\ndepois");
        assert_eq!(m.attachments.len(), 1, "{:?}", m.attachments);
        assert_eq!((m.attachments[0].name.as_str(), m.attachments[0].size), ("grande.jpg", 2 * MB as u64 + 1));
        assert!(m.attachments[0].part.is_some());
        extract_all(&raw, &m.attachments);
    }

    #[test]
    fn total_embutido_tem_limite_e_o_resto_vira_anexo() {
        let pdf = file("application/pdf", "Content-Disposition: attachment; filename=\"a.pdf\"\r\n", b"%PDF");
        let mut parts: Vec<String> = (1..=5).map(|i| photo(&format!("{i}.jpg"), 2 * MB - 1024)).collect();
        parts.push(pdf);
        let (raw, m) = parsed(&multipart("mixed", "m", &parts));
        assert_eq!(images(&m.body_html), 4);
        let names: Vec<_> = m.attachments.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(names, ["a.pdf", "5.jpg"]);
        assert_eq!((m.attachments[0].index, m.attachments[0].part), (0, None));
        assert!(m.attachments[1].part.is_some() && m.attachments[1].index != 0);
        extract_all(&raw, &m.attachments);
    }

    #[test]
    fn formato_que_o_leitor_nao_desenha_vira_anexo() {
        let heic = file("image/heic", "Content-Disposition: inline; filename=\"f.heic\"\r\n", b"heic");
        let (raw, m) = parsed(&multipart("mixed", "m", &[text("plain", "veja"), heic]));
        assert_eq!(m.body_html, "");
        assert_eq!(m.attachments.len(), 1);
        extract_all(&raw, &m.attachments);
    }

    #[test]
    fn imagem_cid_nao_usada_continua_anexo_e_cid_inexistente_nao_quebra() {
        let logo = file("image/png", "Content-ID: <logo@x>\r\n", b"png");
        let (raw, m) = parsed(&multipart("related", "r", &[text("html", "<img src=\"cid:outra@x\">"), logo]));
        assert_eq!(m.body_html, "<img src=\"cid:outra@x\">");
        assert_eq!(m.attachments.len(), 1, "{:?}", m.attachments);
        extract_all(&raw, &m.attachments);
    }

    #[test]
    fn imagem_cid_acima_do_limite_continua_anexo() {
        let big = file("image/png", "Content-ID: <big@x>\r\n", &vec![1u8; 2 * MB + 1]);
        let (raw, m) = parsed(&multipart("related", "r", &[text("html", "<img src=\"cid:big@x\">"), big]));
        assert_eq!(m.attachments.len(), 1, "{:?}", m.attachments);
        assert_eq!(m.attachments[0].part, None);
        extract_all(&raw, &m.attachments);
    }

    #[test]
    fn imagem_do_meio_chamada_por_cid_aparece_uma_vez_so() {
        let img = file("image/png", "Content-ID: <f@x>\r\nContent-Disposition: inline\r\n", b"png");
        let (_, m) = parsed(&multipart("mixed", "m", &[text("html", "<p><img src=\"cid:f@x\"></p>"), img]));
        assert_eq!(images(&m.body_html), 1, "{}", m.body_html);
        assert!(m.attachments.is_empty(), "{:?}", m.attachments);
    }

    #[test]
    fn cid_escrito_no_texto_puro_continua_texto() {
        let img = file("image/png", "Content-ID: <f@x>\r\nContent-Disposition: inline\r\n", b"png");
        let (_, m) = parsed(&multipart("mixed", "m", &[text("plain", "foto: [cid:f@x]"), img]));
        assert_eq!(images(&m.body_html), 1, "{}", m.body_html);
        assert!(m.body_html.contains("foto: [cid:f@x]"), "{}", m.body_html);
    }

    #[test]
    fn cid_que_e_prefixo_de_outro_nao_estraga_a_imagem() {
        let img = |id: &str, data: &[u8]| file("image/png", &format!("Content-ID: <{id}>\r\n"), data);
        let html = text("html", "<img src=\"cid:img1\"><img src=\"cid:img10\">");
        let (_, m) = parsed(&multipart("related", "r", &[html, img("img1", b"um"), img("img10", b"dez")]));
        assert_eq!(m.body_html, "<img src=\"data:image/png;base64,dW0=\"><img src=\"data:image/png;base64,ZGV6\">");
        assert!(m.attachments.is_empty(), "{:?}", m.attachments);
    }

    #[test]
    fn parte_de_texto_vazia_entre_fotos_nao_vira_paragrafo() {
        let parts = [photo("1.jpg", 10), text("plain", "\r\n\r\n"), photo("2.jpg", 10), text("plain", "fim")];
        let (_, m) = parsed(&multipart("mixed", "m", &parts));
        assert_eq!(images(&m.body_html), 2);
        assert_eq!(m.body_html.matches("<p ").count(), 1, "{}", m.body_html);
        assert_eq!(m.body_text, "fim");
    }

    #[test]
    fn texto_montado_como_html_e_escapado_e_mantem_quebras() {
        let photo = file("image/jpeg", "Content-Disposition: inline; filename*=UTF-8''%22%3Cx%3E%20%26.jpg\r\n", b"jpg");
        let (_, m) = parsed(&multipart("mixed", "m", &[text("plain", "<b>a</b> & \"b\"\r\nlinha  2\r\n\r\noutro"), photo]));
        assert!(
            m.body_html.starts_with("<p style=\"white-space:pre-wrap\">&lt;b&gt;a&lt;/b&gt; &amp; &quot;b&quot;<br>linha  2</p><p style=\"white-space:pre-wrap\">outro</p>"),
            "{}",
            m.body_html
        );
        assert!(m.body_html.contains("alt=\"&quot;&lt;x&gt; &amp;.jpg\""), "{}", m.body_html);
    }

    #[test]
    fn alternativa_continua_com_html_no_corpo_e_texto_na_busca() {
        let (_, m) = parsed(&multipart("alternative", "a", &[text("plain", "em texto"), text("html", "<p>em html</p>")]));
        assert_eq!((m.body_text.as_str(), m.body_html.as_str()), ("em texto", "<p>em html</p>"));
    }

    #[test]
    fn foto_dentro_da_alternativa_do_apple_mail_entra_no_corpo_e_sai_da_lista() {
        let html = multipart("mixed", "h", &[text("html", "<p>um</p>"), photo("f.jpg", 10), text("html", "<p>dois</p>")]);
        let (_, m) = parsed(&multipart("alternative", "a", &[text("plain", "um dois"), html]));
        assert_eq!(images(&m.body_html), 1);
        assert_eq!(m.body_text, "um dois");
        assert!(m.attachments.is_empty(), "{:?}", m.attachments);
    }

    #[test]
    fn flowed_vale_so_quando_declarado() {
        let flowed = "Content-Type: text/plain; charset=utf-8; format=Flowed; DelSp=Yes\r\n\r\numa pala  \r\nvra\r\n From aqui";
        assert_eq!(parsed(flowed).1.body_text.trim_end(), "uma pala vra\r\nFrom aqui");
        let fixed = text("plain", "uma  \r\nlinha\r\n From aqui");
        assert_eq!(parsed(&fixed).1.body_text.trim_end(), "uma  \r\nlinha\r\n From aqui");
    }

    #[test]
    fn flowed_reune_por_nivel_de_citacao() {
        let t = "um \r\ndois\r\n> a \r\n> b\r\n>> c \r\n> d\r\n";
        assert_eq!(unflow(t, false), "um dois\r\n> a b\r\n>> c \r\n> d\r\n");
    }

    #[test]
    fn flowed_com_delsp_tira_o_espaco_da_quebra() {
        assert_eq!(unflow("pala \nvra e  \noutra\n", true), "palavra e outra\n");
        assert_eq!(unflow("pala \nvra\n", false), "pala vra\n");
    }

    #[test]
    fn flowed_tira_o_space_stuffing() {
        assert_eq!(unflow(" From o começo\n  recuado\n >não é citação", false), "From o começo\n recuado\n>não é citação");
    }

    #[test]
    fn flowed_nao_reune_assinatura_nem_linha_em_branco() {
        assert_eq!(unflow("tchau \n-- \nAna\n", false), "tchau \n-- \nAna\n");
        assert_eq!(unflow("> -- \n> Ana", false), "> -- \n> Ana");
        assert_eq!(unflow("um \n\ndois \n", false), "um \n\ndois \n");
    }
}
