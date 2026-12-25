//! Anexos: lista para a UI, extração sob demanda e imagens embutidas no HTML (`data:`).

use std::collections::{HashMap, HashSet};

use base64::Engine;
use mail_parser::{MessageParser, MessagePart, MessageRef, PartId};
use serde::{Deserialize, Serialize};

/// Imagem inline maior que isso não é embutida no HTML (o banco local engordaria).
const MAX_INLINE: usize = 2 * 1024 * 1024;
/// Soma máxima das imagens embutidas numa mensagem; o que passar fica na lista de anexos.
const MAX_INLINE_TOTAL: usize = 8 * 1024 * 1024;

/// Partes que o cliente de e-mail usa sozinho (versão AMP, relatório de entrega): não são anexo.
const TECHNICAL: [&str; 3] = ["text/x-amp-html", "message/delivery-status", "text/rfc822-headers"];

/// Assinatura digital. Só é parte técnica dentro de um `multipart/signed`; solta, é um arquivo que alguém anexou.
const SIGNATURE: [&str; 4] = [
    "application/pkcs7-signature",
    "application/x-pkcs7-signature",
    "application/pgp-signature",
    "application/x-pgp-signature",
];

/// Formatos que o leitor sabe desenhar, e os únicos tipos que vão para um `data:` (o que vem no cabeçalho nunca é
/// copiado). Uma foto HEIC ou TIFF no meio do texto vira anexo em vez de imagem quebrada.
const DISPLAYABLE: [&str; 14] = [
    "image/jpeg", "image/jpg", "image/pjpeg", "image/png", "image/x-png", "image/apng", "image/gif", "image/webp",
    "image/bmp", "image/x-ms-bmp", "image/x-icon", "image/vnd.microsoft.icon", "image/avif", "image/svg+xml",
];

/// Anexo de uma mensagem recebida (sem o conteúdo, que se busca no servidor ao salvar).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Attachment {
    pub name: String,
    pub mime: String,
    pub size: u64,
    /// Posição entre as partes de anexo da mensagem; vale para `extract`. Quando há `part`, é um número
    /// depois do último anexo (quantidade de anexos + `part`), para continuar único na lista.
    pub index: u32,
    /// Posição em `msg.parts` de uma mídia do corpo que não pôde ser mostrada nele e não está entre os anexos.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub part: Option<u32>,
}

pub(crate) fn mime_of(part: &MessagePart) -> String {
    part.content_type()
        .map(|c| match c.subtype() {
            Some(s) => format!("{}/{s}", c.ctype()),
            None => c.ctype().to_string(),
        })
        .unwrap_or_else(|| "application/octet-stream".into())
}

/// `signed`: a parte é filha de um `multipart/signed`.
pub(crate) fn is_technical(mime: &str, signed: bool) -> bool {
    let any = |list: &[&str]| list.iter().any(|t| mime.eq_ignore_ascii_case(t));
    any(&TECHNICAL) || (signed && any(&SIGNATURE))
}

/// Filhas de todo `multipart/signed` da mensagem.
fn signed_parts(msg: MessageRef) -> HashSet<PartId> {
    msg.parts()
        .filter(|p| p.is_multipart() && mime_of(p).eq_ignore_ascii_case("multipart/signed"))
        .flat_map(|p| p.children().map(|c| c.id()).collect::<Vec<_>>())
        .collect()
}

/// Tipo da lista `DISPLAYABLE` que a parte declara.
fn displayable_mime(part: &MessagePart) -> Option<&'static str> {
    displayable(&mime_of(part))
}

pub(crate) fn displayable(mime: &str) -> Option<&'static str> {
    DISPLAYABLE.iter().copied().find(|t| mime.eq_ignore_ascii_case(t))
}

pub(crate) fn is_displayable(part: &MessagePart) -> bool {
    displayable_mime(part).is_some()
}

/// Imagem, áudio ou vídeo que o parser põe no meio do corpo.
fn is_body_media(part: &MessagePart) -> bool {
    !part.is_multipart() && !part.is_text() && !part.is_message() && (part.in_html_body() || part.in_text_body())
}

/// O HTML (já em minúsculas, uma vez só para todas as partes) chama a parte pelo `cid:`?
pub(crate) fn is_cid_target(part: &MessagePart, lower: &str) -> bool {
    let Some(cid) = part.content_id().filter(|c| !c.is_empty()) else { return false };
    !cid_positions(lower, &format!("cid:{}", cid.to_ascii_lowercase())).is_empty()
}

/// Onde `needle` (`cid:…`) aparece inteiro, e não como começo de um ID mais longo (`img1` em `img10`).
fn cid_positions(lower: &str, needle: &str) -> Vec<usize> {
    lower
        .match_indices(needle)
        .map(|(at, _)| at)
        .filter(|at| !lower[at + needle.len()..].starts_with(|c: char| c.is_ascii_alphanumeric() || "@._-+".contains(c)))
        .collect()
}

/// Calendário (convite), pelo tipo declarado.
pub(crate) fn is_calendar_part(part: &MessagePart) -> bool {
    !part.is_multipart() && is_calendar_mime(&mime_of(part))
}

pub(crate) fn is_calendar_mime(mime: &str) -> bool {
    ["text/calendar", "application/ics"].iter().any(|t| mime.eq_ignore_ascii_case(t))
}

/// Arquivo de calendário: pelo tipo, ou pelo nome `.ics`.
pub(crate) fn is_ics(part: &MessagePart) -> bool {
    is_calendar_part(part) || given_name(part).is_some_and(|n| n.to_ascii_lowercase().ends_with(".ics"))
}

/// `winmail.dat` do Outlook (TNEF), pelo tipo ou pelo nome.
pub(crate) fn is_tnef(part: &MessagePart) -> bool {
    let mime = mime_of(part);
    !part.is_multipart()
        && (["application/ms-tnef", "application/vnd.ms-tnef"].iter().any(|t| mime.eq_ignore_ascii_case(t))
            || given_name(part).is_some_and(|n| n.eq_ignore_ascii_case("winmail.dat")))
}

/// Nome que veio na mensagem.
fn given_name<'a>(part: &MessagePart<'a>) -> Option<&'a str> {
    part.attachment_name().filter(|n| !n.trim().is_empty())
}

/// Nome do `.eml` de uma mensagem interna que veio sem nome: o assunto dela, curto o bastante para qualquer disco.
fn eml_name(subject: &str) -> String {
    // Barra no assunto é texto, não pasta: `safe_name` sozinho ficaria só com o que vem depois dela.
    let subject = subject.replace(['/', '\\'], "_");
    let mut end = subject.len().min(150);
    while !subject.is_char_boundary(end) {
        end -= 1;
    }
    let name = subject[..end].trim_matches(|c: char| c == '.' || c.is_whitespace());
    if name.is_empty() {
        "mensagem.eml".into()
    } else {
        format!("{}.eml", safe_name(name))
    }
}

/// Nome do anexo na lista, igual em `list` e `extract`.
fn name_of(part: &MessagePart, index: usize) -> String {
    if let Some(name) = given_name(part) {
        return name.to_string();
    }
    if let Some(nested) = part.nested() {
        return eml_name(nested.subject().unwrap_or_default());
    }
    if is_calendar_part(part) {
        return "convite.ics".into();
    }
    format!("anexo-{}", index + 1)
}

/// Tamanho decodificado de uma parte que não foi baixada (`skeleton`): a estimativa e o mínimo possível.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Omitted {
    pub(crate) size: usize,
    pub(crate) least: usize,
}

/// Uma imagem de `len` bytes ainda cabe nos limites, com `used` já embutidos?
pub(crate) fn may_embed(used: usize, len: usize) -> bool {
    len <= MAX_INLINE && used.saturating_add(len) <= MAX_INLINE_TOTAL
}

/// Imagens já mostradas no corpo de uma mensagem e quanto elas somam.
#[derive(Default)]
pub(crate) struct Embed {
    used: usize,
    pub(crate) shown: HashSet<PartId>,
    /// Partes vazias porque não foram baixadas. Sem nenhuma, a mensagem está inteira.
    omitted: HashMap<PartId, Omitted>,
    /// Das omitidas, as que o corpo precisava: o resultado não vale até elas serem baixadas.
    pub(crate) missed: HashSet<PartId>,
}

impl Embed {
    pub(crate) fn with_omitted(omitted: HashMap<PartId, Omitted>) -> Self {
        Self { omitted, ..Self::default() }
    }

    pub(crate) fn is_omitted(&self, part: &MessagePart) -> bool {
        self.omitted.contains_key(&part.id())
    }

    /// O corpo vai ler o texto desta parte.
    pub(crate) fn needs(&mut self, part: &MessagePart) {
        if self.is_omitted(part) {
            self.missed.insert(part.id());
        }
    }

    /// Tamanho decodificado, ou a estimativa quando a parte não foi baixada.
    fn size(&self, part: &MessagePart) -> usize {
        self.omitted.get(&part.id()).map_or_else(|| part.decoded_len(), |o| o.size)
    }

    /// `data:` URL da imagem, para aparecer `copies` vezes no HTML, marcando a parte como mostrada. Cada cópia
    /// conta no total. `None`: não é imagem que se desenha, ou passa de um dos limites.
    pub(crate) fn data_url(&mut self, part: &MessagePart, copies: usize) -> Option<String> {
        // Apelidos antigos saem com o nome de hoje: o editor, ao citar, só aceita os tipos comuns.
        let mime = match displayable_mime(part)? {
            "image/pjpeg" => "image/jpeg",
            "image/x-png" | "image/apng" => "image/png",
            mime => mime,
        };
        // A que não foi baixada conta pelo mínimo: se nem assim cabe, também não caberia inteira.
        let omitted = self.omitted.get(&part.id()).map(|o| o.least);
        let len = omitted.unwrap_or_else(|| part.decoded_len());
        let used = self.used.saturating_add(len.saturating_mul(copies));
        if len > MAX_INLINE || used > MAX_INLINE_TOTAL {
            return None;
        }
        self.used = used;
        if omitted.is_some() {
            self.missed.insert(part.id());
            return None;
        }
        self.shown.insert(part.id());
        Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(part.decoded())))
    }
}

fn attachment(part: &MessagePart, index: usize, id: Option<PartId>, size: usize) -> Attachment {
    Attachment { name: name_of(part, index), mime: mime_of(part), size: size as u64, index: index as u32, part: id }
}

/// Anexos de verdade: ficam de fora as partes técnicas, as imagens já mostradas no corpo (`embed`) e o calendário
/// sem nome quando o mesmo convite também veio num `.ics` com nome.
/// Mídia do corpo que não foi mostrada e não está entre os anexos entra no fim, com `part`.
pub(crate) fn list(msg: MessageRef, embed: &Embed) -> Vec<Attachment> {
    let count = msg.attachments().count();
    let named_ics = msg.attachments().any(|p| given_name(&p).is_some() && is_ics(&p));
    let signed = signed_parts(msg);
    let mut out: Vec<Attachment> = msg
        .attachments()
        .enumerate()
        .filter(|(_, p)| !embed.shown.contains(&p.id()) && !is_technical(&mime_of(p), signed.contains(&p.id())))
        .filter(|(_, p)| !(named_ics && given_name(p).is_none() && is_calendar_part(p)))
        .map(|(i, p)| attachment(&p, i, None, embed.size(&p)))
        .collect();
    out.extend(
        msg.parts()
            .filter(|p| is_body_media(p) && !p.is_attachment() && !embed.shown.contains(&p.id()))
            .map(|p| attachment(&p, count + p.id() as usize, Some(p.id()), embed.size(&p))),
    );
    out
}

/// Troca `cid:ID` por `data:` URL, para a imagem aparecer no iframe isolado e sem rede.
pub(crate) fn inline_cids(msg: MessageRef, html: String, embed: &mut Embed) -> String {
    let mut html = html;
    // Uma cópia em minúsculas para procurar: refeita só quando o HTML muda.
    let mut lower = html.to_ascii_lowercase();
    for p in msg.parts() {
        let Some(cid) = p.content_id().filter(|c| !c.is_empty()) else { continue };
        let needle = format!("cid:{cid}").to_ascii_lowercase();
        let found = cid_positions(&lower, &needle);
        if found.is_empty() {
            continue;
        }
        let Some(url) = embed.data_url(&p, found.len()) else { continue };
        let mut out = String::with_capacity(html.len());
        let mut at = 0;
        for pos in found {
            out.push_str(&html[at..pos]);
            out.push_str(&url);
            at = pos + needle.len();
        }
        out.push_str(&html[at..]);
        html = out;
        lower = html.to_ascii_lowercase();
    }
    html
}

/// Tudo o que se extrai de uma mensagem, como `(index, parte, part)`: os anexos e a mídia do corpo.
fn extractable<'a>(root: MessageRef<'a>) -> impl Iterator<Item = (usize, MessagePart<'a>, Option<PartId>)> {
    let count = root.attachments().count();
    root.attachments()
        .enumerate()
        .map(|(i, p)| (i, p, None))
        .chain(root.parts().filter(|p| is_body_media(p) && !p.is_attachment()).map(move |p| (count + p.id() as usize, p, Some(p.id()))))
}

fn content((index, part, id): (usize, MessagePart, Option<PartId>)) -> (Attachment, Vec<u8>) {
    let data = part.decoded().into_owned();
    (attachment(&part, index, id, data.len()), data)
}

/// Conteúdo do anexo `index` de uma mensagem completa.
pub fn extract(raw: &[u8], index: u32) -> Option<(Attachment, Vec<u8>)> {
    let msg = MessageParser::default().parse(raw)?;
    let found = extractable(msg.root()).find(|x| x.0 == index as usize).map(content);
    found
}

/// Como `extract`, para um item da lista gravada, que pode ter saído só da estrutura do servidor: se na posição dele
/// há outro nome ou tipo e um único anexo da mensagem tem os listados, é esse. Sem candidato único, vale a posição.
pub fn extract_listed(raw: &[u8], listed: &Attachment) -> Option<(Attachment, Vec<u8>)> {
    let msg = MessageParser::default().parse(raw)?;
    let same = |x: &(usize, MessagePart, Option<PartId>)| {
        name_of(&x.1, x.0) == listed.name && mime_of(&x.1).eq_ignore_ascii_case(&listed.mime)
    };
    let at = extractable(msg.root()).find(|x| x.0 == listed.index as usize);
    if at.as_ref().is_some_and(same) {
        return at.map(content);
    }
    let mut named = extractable(msg.root()).filter(same);
    let found = match (named.next(), named.next()) {
        (Some(only), None) => Some(only),
        _ => at,
    };
    found.map(content)
}

/// Maior anexo que a pré-visualização carrega na interface; acima disso só se salva.
pub const PREVIEW_MAX: usize = 25 * 1024 * 1024;

/// Conteúdo do anexo `index` para a pré-visualização: recusa o que passa de `PREVIEW_MAX`.
pub fn extract_for_preview(raw: &[u8], index: u32) -> Result<Vec<u8>, String> {
    let (att, data) = extract(raw, index).ok_or_else(|| "anexo não encontrado na mensagem".to_string())?;
    if data.len() > PREVIEW_MAX {
        return Err(format!("{} é grande demais para visualizar; salve para abrir.", att.name));
    }
    Ok(data)
}

/// Anexos listados de uma mensagem, prontos para reenviar (encaminhar): conteúdo em base64.
pub fn to_outgoing(raw: &[u8], listed: &[Attachment]) -> Vec<crate::send::OutAttachment> {
    listed
        .iter()
        .filter_map(|a| extract_listed(raw, a))
        .map(|(a, data)| crate::send::OutAttachment {
            name: a.name,
            mime: a.mime,
            data: base64::engine::general_purpose::STANDARD.encode(data),
        })
        .collect()
}

/// Nome seguro para gravar em disco: sem pastas, sem caracteres proibidos no Windows.
pub fn safe_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let clean: String = base.chars().map(|c| if c.is_control() || "<>:\"|?*".contains(c) { '_' } else { c }).collect();
    // Ponto e espaço nas pontas: o Windows os descarta ao gravar, e `.nome` é arquivo oculto no Linux.
    let clean = clean.trim_matches(|c: char| c == '.' || c.is_whitespace()).to_string();
    if clean.is_empty() {
        "anexo".into()
    } else {
        clean
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RAW: &[u8] = b"From: a@b.c\r\nSubject: x\r\nMIME-Version: 1.0\r\n\
Content-Type: multipart/mixed; boundary=\"m\"\r\n\r\n\
--m\r\nContent-Type: multipart/related; boundary=\"r\"\r\n\r\n\
--r\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>oi</p><img src=\"cid:logo@x\">\r\n\
--r\r\nContent-Type: image/png\r\nContent-ID: <logo@x>\r\nContent-Transfer-Encoding: base64\r\n\r\niVBORw0KGgo=\r\n\
--r--\r\n\
--m\r\nContent-Type: application/pdf; name=\"proposta.pdf\"\r\nContent-Disposition: attachment; filename=\"proposta.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\nSGVsbG8gUERG\r\n\
--m\r\nContent-Type: text/plain; name=\"notas.txt\"\r\nContent-Disposition: attachment; filename=\"notas.txt\"\r\n\r\nlinha um\r\n\
--m--\r\n";

    /// A lista como o `parse` a monta: depois de embutir o que o HTML mostra.
    fn listed(raw: &[u8]) -> Vec<Attachment> {
        let msg = MessageParser::default().parse(raw).unwrap();
        let mut embed = Embed::default();
        inline_cids(msg.root(), "<p>oi</p><img src=\"cid:logo@x\">".into(), &mut embed);
        list(msg.root(), &embed)
    }

    #[test]
    fn lista_anexos_sem_a_imagem_inline() {
        let l = listed(RAW);
        let nomes: Vec<_> = l.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(nomes, ["proposta.pdf", "notas.txt"], "{l:?}");
        assert_eq!(l[0].mime, "application/pdf");
        assert_eq!(l[0].size, 9);
        assert_eq!(l[1].mime, "text/plain");
    }

    #[test]
    fn assinatura_anexada_por_alguem_continua_na_lista() {
        // Fora de um `multipart/signed`, um `.p7s` é arquivo de verdade (contrato assinado): aparece e se extrai.
        let raw = b"From: a@b.c\r\nSubject: x\r\nMIME-Version: 1.0\r\n\
Content-Type: multipart/mixed; boundary=\"m\"\r\n\r\n\
--m\r\nContent-Type: text/plain\r\n\r\nsegue o contrato assinado\r\n\
--m\r\nContent-Type: application/pkcs7-signature; name=\"contrato.pdf.p7s\"\r\nContent-Disposition: attachment; filename=\"contrato.pdf.p7s\"\r\nContent-Transfer-Encoding: base64\r\n\r\nSGVsbG8gUERG\r\n\
--m--\r\n";
        let msg = MessageParser::default().parse(&raw[..]).unwrap();
        let l = list(msg.root(), &Embed::default());
        assert_eq!(l.iter().map(|a| a.name.as_str()).collect::<Vec<_>>(), ["contrato.pdf.p7s"], "{l:?}");
        assert_eq!(extract(raw, l[0].index).unwrap().1, b"Hello PDF");

        // A mesma parte como assinatura da mensagem (`multipart/signed`) some da lista.
        let raw = b"From: a@b.c\r\nSubject: x\r\nMIME-Version: 1.0\r\n\
Content-Type: multipart/signed; boundary=\"s\"; protocol=\"application/pkcs7-signature\"\r\n\r\n\
--s\r\nContent-Type: text/plain\r\n\r\nmensagem assinada\r\n\
--s\r\nContent-Type: application/pkcs7-signature; name=\"smime.p7s\"\r\nContent-Disposition: attachment; filename=\"smime.p7s\"\r\nContent-Transfer-Encoding: base64\r\n\r\nSGVsbG8gUERG\r\n\
--s--\r\n";
        let msg = MessageParser::default().parse(&raw[..]).unwrap();
        assert!(list(msg.root(), &Embed::default()).is_empty());
    }

    #[test]
    fn extrai_pelo_indice_e_decodifica() {
        let l = listed(RAW);
        let (att, data) = extract(RAW, l[0].index).unwrap();
        assert_eq!(att.name, "proposta.pdf");
        assert_eq!(data, b"Hello PDF");
        // O índice continua sendo a posição entre os anexos do parser (o que versões anteriores gravaram), mesmo
        // com a imagem de antes escondida da lista.
        assert_eq!((l[0].index, att.part), (1, None));
        // Índice além dos anexos só vale para mídia do corpo; apontando para texto, não devolve nada.
        let msg = MessageParser::default().parse(RAW).unwrap();
        let count = msg.attachments().count();
        assert!(msg.parts().all(|p| extract(RAW, (count + p.id() as usize) as u32).is_none()));
        let (_, txt) = extract(RAW, l[1].index).unwrap();
        assert_eq!(txt, b"linha um");
        assert!(extract(RAW, 99).is_none());
    }

    #[test]
    fn extract_listed_acha_o_listado_ou_fica_na_posicao() {
        let part = |name: &str, body: &str| {
            format!("--m\r\nContent-Type: text/csv\r\nContent-Disposition: attachment; filename=\"{name}\"\r\n\r\n{body}\r\n")
        };
        let raw = |parts: &[(&str, &str)]| {
            let body: String = parts.iter().map(|(n, b)| part(n, b)).collect();
            format!("From: a@b.c\r\nContent-Type: multipart/mixed; boundary=\"m\"\r\n\r\n{body}--m--\r\n").into_bytes()
        };
        let listed = |name: &str, index| Attachment { name: name.into(), mime: "TEXT/CSV".into(), size: 0, index, part: None };
        let got = |raw: &[u8], a: &Attachment| extract_listed(raw, a).map(|(a, data)| (a.index, String::from_utf8(data).unwrap()));
        let pair = raw(&[("a.csv", "um"), ("b.csv", "dois")]);
        // Posição certa.
        assert_eq!(got(&pair, &listed("b.csv", 1)), Some((1, "dois".into())));
        // A mensagem tem os anexos em outra ordem que a lista: acha pelo nome, mesmo com a posição fora do alcance.
        assert_eq!(got(&pair, &listed("b.csv", 0)), Some((1, "dois".into())));
        assert_eq!(got(&pair, &listed("a.csv", 7)), Some((0, "um".into())));
        // Nome que não existe (lista provisória) e tipo que não bate: fica a posição.
        assert_eq!(got(&pair, &listed("anexo-1", 1)), Some((1, "dois".into())));
        assert_eq!(got(&pair, &Attachment { mime: "application/pdf".into(), ..listed("b.csv", 0) }), Some((0, "um".into())));
        assert_eq!(got(&pair, &listed("anexo-9", 8)), None);
        // Dois com o mesmo nome: cada um na sua posição, e sem candidato único fica a posição.
        let twins = raw(&[("a.csv", "um"), ("a.csv", "dois"), ("c.csv", "tres")]);
        assert_eq!(got(&twins, &listed("a.csv", 1)), Some((1, "dois".into())));
        assert_eq!(got(&twins, &listed("a.csv", 2)), Some((2, "tres".into())));
        // Encaminhar usa a mesma regra.
        let out = to_outgoing(&pair, &[listed("b.csv", 0)]);
        assert_eq!((out[0].name.as_str(), out[0].data.as_str()), ("b.csv", "ZG9pcw=="));
    }

    #[test]
    fn prepara_anexos_para_encaminhar() {
        let l = listed(RAW);
        let out = to_outgoing(RAW, &l);
        assert_eq!(out.len(), 2);
        assert_eq!((out[0].name.as_str(), out[0].data.as_str()), ("proposta.pdf", "SGVsbG8gUERG"));
        assert_eq!(out[1].mime, "text/plain");
    }

    #[test]
    fn cid_vira_data_url() {
        let msg = MessageParser::default().parse(RAW).unwrap();
        let out = inline_cids(msg.root(), "<img src=\"cid:logo@x\"><img src=\"CID:LOGO@x\">".into(), &mut Embed::default());
        assert_eq!(out.matches("data:image/png;base64,iVBORw0KGgo=").count(), 2, "{out}");
        assert!(!out.to_lowercase().contains("cid:"));
    }

    #[test]
    fn previa_devolve_o_conteudo_e_recusa_o_inexistente() {
        let l = {
            let m = MessageParser::default().parse(RAW).unwrap();
            list(m.root(), &Embed::default())
        };
        let pdf = l.iter().find(|a| a.name.ends_with(".pdf")).expect("anexo pdf");
        let data = extract_for_preview(RAW, pdf.index).unwrap();
        assert_eq!(data, b"Hello PDF");
        assert!(extract_for_preview(RAW, 99).unwrap_err().contains("não encontrado"));
    }

    #[test]
    fn data_url_so_usa_tipo_da_lista() {
        let part = |mime: &str| {
            format!("Content-Type: {mime}\r\nContent-Transfer-Encoding: base64\r\n\r\niVBORw0KGgo=\r\n").into_bytes()
        };
        let url = |mime: &str| Embed::default().data_url(&MessageParser::default().parse(&part(mime)).unwrap().root().parts().next().unwrap(), 1);
        for (declared, used) in [("IMAGE/PNG", "image/png"), ("image/x-png", "image/png"), ("image/pjpeg", "image/jpeg")] {
            assert_eq!(url(declared), Some(format!("data:{used};base64,iVBORw0KGgo=")), "{declared}");
        }
        for mime in ["image/tiff", "image/heic", "image/png\"onerror=\"x", "text/html", "image"] {
            assert_eq!(url(mime).filter(|u| !u.starts_with("data:image/png;")), None, "{mime}");
        }
    }

    #[test]
    fn nome_seguro() {
        assert_eq!(safe_name("../../etc/passwd"), "passwd");
        assert_eq!(safe_name("a:b?.txt"), "a_b_.txt");
        assert_eq!(safe_name(".."), "anexo");
        // O Windows apaga ponto e espaço no fim do nome: o gravado ficaria diferente do mostrado.
        assert_eq!(safe_name("a ."), "a");
        assert_eq!(safe_name("relatório . "), "relatório");
        assert_eq!(safe_name(" . "), "anexo");
    }
}
