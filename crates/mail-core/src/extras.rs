//! O que o leitor mostra além do corpo: o convite de reunião, a mensagem que veio dentro da outra e o aviso de
//! formato que não se abre (`winmail.dat`). Sai do `parse`, junto do corpo, e é gravado em `messages.extras`.

use mail_parser::{Charset, MessagePart, MessageRef};
use serde::{Deserialize, Serialize};

use crate::attachments::{self, Attachment, Embed};
use crate::body;
use crate::search::days_in_month;

/// Mensagens internas abertas no leitor; as demais ficam só como anexo.
pub(crate) const MAX_INNER: usize = 5;
/// Do `.ics`, só o começo é lido (um convite de verdade tem poucos KB) e cada texto é cortado: `extras` vai para o
/// banco e para a tela a cada abertura.
const MAX_CALENDAR: usize = 1024 * 1024;
const MAX_FIELD: usize = 500;

/// Só as chaves com algo a mostrar saem no JSON; sem nada, fica `{}`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Extras {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub invite: Option<Invite>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub inner: Vec<Inner>,
    /// `"tnef"`: há conteúdo dentro de um `winmail.dat`, que o leitor não abre.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
}

impl Extras {
    pub fn is_empty(&self) -> bool {
        self.invite.is_none() && self.inner.is_empty() && self.notice.is_none()
    }
}

/// Primeiro `VEVENT` do calendário da mensagem. O núcleo não converte fuso: `start`/`end` são a hora de parede.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Invite {
    pub summary: String,
    /// `AAAA-MM-DDTHH:MM:SS`.
    pub start: String,
    pub end: Option<String>,
    pub all_day: bool,
    /// `"UTC"`, o `TZID` do `.ics`, ou `None` (hora flutuante, ou dia inteiro).
    pub tzid: Option<String>,
    pub location: String,
    pub organizer_name: String,
    pub organizer_addr: String,
    /// Quantos `ATTENDEE`.
    pub attendees: u32,
    /// `METHOD` do calendário (`REQUEST`, `CANCEL`, `REPLY`…); vazio se não houver.
    pub method: String,
    /// `index` do `.ics` na lista de anexos.
    pub attachment: Option<u32>,
    /// Reunião única e ainda na primeira versão (sem repetição nem `SEQUENCE` acima de 0): o cartão diz tudo o que o e-mail diz sobre ela.
    /// `false` também no que foi gravado antes de o campo existir.
    #[serde(default)]
    pub simple: bool,
}

/// Uma `message/rfc822` de dentro da mensagem, já legível.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Inner {
    pub from_name: String,
    pub from_addr: String,
    pub subject: String,
    /// Segundos Unix; 0 quando a mensagem interna não tem `Date`.
    pub date: i64,
    pub body_text: String,
    /// Vazio quando a interna só tem texto; com as imagens `cid:` já embutidas.
    pub body_html: String,
    /// `index` do `.eml` na lista de anexos.
    pub attachment: Option<u32>,
}

/// `listed` é a lista de anexos já montada: é dela que saem os índices.
pub(crate) fn collect(msg: MessageRef, listed: &[Attachment], embed: &mut Embed) -> Extras {
    // O `index` de um anexo comum é a posição em `msg.attachments()`.
    let index_of = |part: &MessagePart| {
        let pos = msg.attachments().position(|p| p.id() == part.id())? as u32;
        listed.iter().any(|a| a.index == pos).then_some(pos)
    };

    // Um calendário ilegível não esconde o seguinte.
    let invite = msg.parts().filter(attachments::is_calendar_part).find_map(|part| {
        let mut invite = parse_calendar(&calendar_text(&part))?;
        // O calendário sem nome sai da lista quando há um `.ics` com nome: aponta para o que ficou.
        invite.attachment = index_of(&part).or_else(|| msg.attachments().filter(attachments::is_ics).find_map(|p| index_of(&p)));
        Some(invite)
    });

    let inner = msg
        .parts()
        .filter_map(|part| Some((part.nested()?, part)))
        .take(MAX_INNER)
        .filter_map(|(nested, part)| {
            // Grande demais para vir junto (`skeleton`): fica só o `.eml` na lista.
            if embed.is_omitted(&part) {
                return None;
            }
            let from = nested.from().and_then(|f| f.first());
            let body = body::compose(nested, embed);
            Some(Inner {
                from_name: from.and_then(|f| f.name()).unwrap_or_default().to_string(),
                from_addr: from.and_then(|f| f.address()).unwrap_or_default().to_string(),
                subject: nested.subject().unwrap_or_default().to_string(),
                date: nested.date().map(|d| d.to_timestamp()).unwrap_or(0),
                body_text: body.text,
                body_html: body.html,
                attachment: index_of(&part),
            })
        })
        .collect();

    let notice = msg.parts().any(|p| attachments::is_tnef(&p)).then(|| "tnef".to_string());
    Extras { invite, inner, notice }
}

/// Texto do calendário. As linhas são desdobradas ainda em bytes, porque a RFC 5545 permite dobrar no meio de um
/// caractere UTF-8.
fn calendar_text(part: &MessagePart) -> String {
    let charset = part.content_type().and_then(|c| c.attribute("charset")).map(str::to_ascii_lowercase);
    // Outro charset declarado: quem converte é o parser de e-mail.
    if charset.is_some_and(|c| c != "utf-8" && c != "us-ascii") {
        if let Some(text) = part.text() {
            return String::from_utf8(unfold(capped(text.as_bytes()))).unwrap_or_default();
        }
    }
    String::from_utf8(unfold(capped(&part.decoded())))
        .unwrap_or_else(|e| Charset::Windows1252.decode(e.as_bytes()).into_owned())
}

/// Até `MAX_CALENDAR` bytes, cortando onde uma linha acaba de verdade: uma dobra pode partir um caractere ao meio.
fn capped(raw: &[u8]) -> &[u8] {
    if raw.len() <= MAX_CALENDAR {
        return raw;
    }
    let ends_line = |&i: &usize| raw[i] == b'\n' && !matches!(raw[i + 1], b' ' | b'\t');
    let end = (0..MAX_CALENDAR).rev().find(ends_line).map_or(0, |i| i + 1);
    &raw[..end]
}

fn clip(mut s: String) -> String {
    if let Some((end, _)) = s.char_indices().nth(MAX_FIELD) {
        s.truncate(end);
    }
    s
}

/// Junta as linhas dobradas: quebra seguida de espaço ou tab continua a linha anterior.
fn unfold(raw: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(raw.len());
    let mut i = 0;
    while i < raw.len() {
        let skip = match &raw[i..] {
            [b'\r', b'\n', b' ' | b'\t', ..] => 3,
            [b'\n', b' ' | b'\t', ..] => 2,
            _ => 0,
        };
        if skip == 0 {
            out.push(raw[i]);
            i += 1;
        } else {
            i += skip;
        }
    }
    out
}

/// Uma linha `NOME;PARAM=valor;PARAM="valor":VALOR`.
struct Line<'a> {
    name: String,
    params: Vec<(String, &'a str)>,
    value: &'a str,
}

impl<'a> Line<'a> {
    fn parse(line: &'a str) -> Option<Self> {
        // Dentro de aspas, `;` e `:` fazem parte do valor do parâmetro.
        let mut quoted = false;
        let mut pieces = Vec::new();
        let mut start = 0;
        for (i, c) in line.char_indices() {
            match c {
                '"' => quoted = !quoted,
                ';' if !quoted => {
                    pieces.push(&line[start..i]);
                    start = i + 1;
                }
                ':' if !quoted => {
                    pieces.push(&line[start..i]);
                    let mut pieces = pieces.into_iter();
                    let name = pieces.next()?.to_ascii_uppercase();
                    let params = pieces
                        .filter_map(|p| p.split_once('='))
                        .map(|(k, v)| (k.to_ascii_uppercase(), v.trim_matches('"')))
                        .collect();
                    return Some(Line { name, params, value: &line[i + 1..] });
                }
                _ => {}
            }
        }
        None
    }

    fn param(&self, name: &str) -> Option<&'a str> {
        self.params.iter().find(|(k, _)| k == name).map(|(_, v)| *v).filter(|v| !v.is_empty())
    }
}

/// Desfaz os escapes de um valor TEXT: `\n`, `\,`, `\;` e `\\`.
fn unescape(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut chars = value.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('n' | 'N') => out.push('\n'),
            Some(e @ (',' | ';' | '\\')) => out.push(e),
            Some(other) => out.extend(['\\', other]),
            None => out.push('\\'),
        }
    }
    out
}

/// `AAAAMMDD` ou `AAAAMMDDTHHMMSS[Z]` → (`AAAA-MM-DDTHH:MM:SS`, só data, em UTC). `None`: não é uma data válida.
fn date_time(value: &str) -> Option<(String, bool, bool)> {
    let value = value.trim();
    let (value, utc) = match value.strip_suffix(['Z', 'z']) {
        Some(v) => (v, true),
        None => (value, false),
    };
    let (date, time) = match value.split_once('T') {
        Some((d, t)) => (d, Some(t)),
        None => (value, None),
    };
    let digits = |s: &str, len: usize| s.len() == len && s.bytes().all(|b| b.is_ascii_digit());
    if !digits(date, 8) || time.is_some_and(|t| !digits(t, 6)) {
        return None;
    }
    let number = |s: &str| s.parse::<u32>().ok();
    let (year, month, day) = (number(&date[..4])?, number(&date[4..6])?, number(&date[6..])?);
    let t = time.unwrap_or("000000");
    let (hour, minute, second) = (number(&t[..2])?, number(&t[2..4])?, number(&t[4..])?);
    if !(1..=12).contains(&month) || day == 0 || i64::from(day) > days_in_month(year.into(), month.into()) || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    // Segundo bissexto (60) não existe para o `Date` da tela.
    let second = second.min(59);
    let out = format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}");
    Some((out, time.is_none(), utc && time.is_some()))
}

/// Primeiro `VEVENT` de um calendário já desdobrado. Sem `DTSTART` válido não há o que mostrar.
pub(crate) fn parse_calendar(text: &str) -> Option<Invite> {
    let mut invite = Invite::default();
    // Componentes abertos: só valem as propriedades do próprio `VEVENT`, não as do `VALARM` ou `VTIMEZONE`.
    let mut open: Vec<String> = Vec::new();
    let mut seen_event = false;
    // Quantos `VEVENT` estão abertos: varrer `open` a cada `METHOD` seria quadrático num `.ics` hostil.
    let mut events = 0usize;
    invite.simple = true;
    for line in text.lines().filter_map(Line::parse) {
        match line.name.as_str() {
            "BEGIN" => {
                let component = line.value.trim().to_ascii_uppercase();
                events += usize::from(component == "VEVENT");
                open.push(component);
            }
            "END" => {
                if open.pop().is_some_and(|c| c == "VEVENT") {
                    events -= 1;
                    seen_event = true;
                }
            }
            "METHOD" if events == 0 => invite.method = clip(line.value.trim().to_ascii_uppercase()),
            _ if !seen_event && open.last().is_some_and(|c| c == "VEVENT") => match line.name.as_str() {
                "SUMMARY" => invite.summary = clip(unescape(line.value)),
                "LOCATION" => invite.location = clip(unescape(line.value)),
                "DTSTART" => {
                    if let Some((at, all_day, utc)) = date_time(line.value) {
                        invite.start = at;
                        invite.all_day = all_day;
                        invite.tzid = match (all_day, utc) {
                            (true, _) => None,
                            (_, true) => Some("UTC".into()),
                            _ => line.param("TZID").map(|t| clip(t.to_string())),
                        };
                    }
                }
                "DTEND" => invite.end = date_time(line.value).map(|(at, _, _)| at),
                "ORGANIZER" => {
                    invite.organizer_name = clip(line.param("CN").unwrap_or_default().to_string());
                    let value = line.value.trim();
                    invite.organizer_addr = match value.split_once(':') {
                        Some((scheme, addr)) if scheme.eq_ignore_ascii_case("mailto") => clip(addr.to_string()),
                        _ => String::new(),
                    };
                }
                "ATTENDEE" => invite.attendees += 1,
                "RRULE" | "RDATE" | "RECURRENCE-ID" => invite.simple = false,
                "SEQUENCE" => invite.simple &= line.value.trim() == "0",
                _ => {}
            },
            _ => {}
        }
    }
    (!invite.start.is_empty()).then_some(invite)
}

#[cfg(test)]
mod tests {
    use base64::engine::general_purpose::STANDARD as B64;
    use base64::Engine;

    use super::{parse_calendar, Invite};
    use crate::attachments;
    use crate::body::tests::{multipart, parsed};
    use crate::imap_sync;
    use crate::store::NewMessage;

    fn calendar(event: &str) -> String {
        format!("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\n{event}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n")
    }

    fn invite(event: &str) -> Invite {
        let unfolded = String::from_utf8(super::unfold(calendar(event).as_bytes())).unwrap();
        parse_calendar(&unfolded).expect("convite")
    }

    fn mixed(parts: &[String]) -> String {
        multipart("mixed", "m", parts)
    }

    fn text(body: &str) -> String {
        format!("Content-Type: text/plain; charset=utf-8\r\n\r\n{body}")
    }

    fn encoded(headers: &str, data: &[u8]) -> String {
        format!("{headers}\r\nContent-Transfer-Encoding: base64\r\n\r\n{}", B64.encode(data))
    }

    fn forwarded(subject: &str, body: &str) -> String {
        let subject = if subject.is_empty() { String::new() } else { format!("Subject: {subject}\r\n") };
        format!("Content-Type: message/rfc822\r\n\r\nFrom: Bia <bia@exemplo.com>\r\n{subject}\r\n{body}")
    }

    fn names(m: &NewMessage) -> Vec<&str> {
        m.attachments.iter().map(|a| a.name.as_str()).collect()
    }

    #[test]
    fn so_reuniao_unica_na_primeira_versao_e_simples() {
        let simple = |extra: &str| invite(&format!("DTSTART:20270112T130000Z{extra}")).simple;
        assert!(simple("") && simple("\r\nSEQUENCE:0"));
        for extra in ["RRULE:FREQ=WEEKLY", "RDATE:20270119T130000Z", "RECURRENCE-ID:20270112T130000Z", "SEQUENCE:1"] {
            assert!(!simple(&format!("\r\n{extra}")), "{extra}");
        }
        // Gravado por versão anterior, sem o campo.
        let old = r#"{"summary":"","start":"","end":null,"all_day":false,"tzid":null,"location":"","organizer_name":"","organizer_addr":"","attendees":0,"method":"","attachment":null}"#;
        assert!(!serde_json::from_str::<Invite>(old).unwrap().simple);
    }

    #[test]
    fn linha_dobrada_no_meio_do_titulo_e_escapes() {
        let i = invite("DTSTART:20270112T130000Z\r\nSUMMARY:Alinha\r\n mento\\, etapa 2\\; fim\\\\n\\n\r\n\tsegunda linha\r\nLOCATION:Sala\\Nterreo");
        assert_eq!(i.summary, "Alinhamento, etapa 2; fim\\n\nsegunda linha");
        assert_eq!(i.location, "Sala\nterreo");
    }

    /// A RFC 5545 dobra por octeto: a quebra pode cair no meio de um acento.
    #[test]
    fn dobra_no_meio_de_um_caractere_utf8() {
        let cal = calendar("DTSTART:20270112T130000Z\r\nSUMMARY:Reuni#o").into_bytes();
        let at = cal.iter().position(|&b| b == b'#').unwrap();
        let mut raw = b"Content-Type: text/calendar; charset=utf-8\r\n\r\n".to_vec();
        raw.extend(&cal[..at]);
        raw.extend(b"\xc3\r\n \xa3");
        raw.extend(&cal[at + 1..]);
        let m = imap_sync::parse(1, &raw, false, false, 0, "");
        assert_eq!(m.extras.invite.unwrap().summary, "Reunião");
    }

    #[test]
    fn horario_com_tzid_dia_inteiro_e_flutuante() {
        let zoned = invite("DTSTART;TZID=America/Sao_Paulo:20270112T100000\r\nDTEND;TZID=America/Sao_Paulo:20270112T110000");
        assert_eq!((zoned.start.as_str(), zoned.end.as_deref()), ("2027-01-12T10:00:00", Some("2027-01-12T11:00:00")));
        assert_eq!((zoned.tzid.as_deref(), zoned.all_day), (Some("America/Sao_Paulo"), false));
        let quoted = invite("DTSTART;TZID=\"(UTC-03:00) Brasilia\":20270112T100000");
        assert_eq!(quoted.tzid.as_deref(), Some("(UTC-03:00) Brasilia"));
        let day = invite("DTSTART;VALUE=DATE:20270112\r\nDTEND;VALUE=DATE:20270113");
        assert_eq!((day.start.as_str(), day.end.as_deref()), ("2027-01-12T00:00:00", Some("2027-01-13T00:00:00")));
        assert_eq!((day.tzid, day.all_day), (None, true));
        let floating = invite("DTSTART:20270112T100000");
        assert_eq!((floating.tzid, floating.all_day, floating.end), (None, false, None));
    }

    #[test]
    fn metodo_organizador_sem_nome_e_alarme_ignorado() {
        let cal = "BEGIN:VCALENDAR\nMETHOD:cancel\nBEGIN:VTIMEZONE\nBEGIN:STANDARD\nDTSTART:19700101T000000\nEND:STANDARD\nEND:VTIMEZONE\n\
BEGIN:VEVENT\nDTSTART:20270112T130000Z\nSUMMARY:Cancelada\nORGANIZER:MAILTO:ana@exemplo.com\n\
ATTENDEE;CN=\"Silva; Bia: TI\":mailto:bia@exemplo.com\nATTENDEE:mailto:c@exemplo.com\n\
BEGIN:VALARM\nSUMMARY:alarme\nATTENDEE:mailto:x@exemplo.com\nEND:VALARM\nEND:VEVENT\n\
BEGIN:VEVENT\nDTSTART:20300101T000000Z\nSUMMARY:segundo\nATTENDEE:mailto:y@exemplo.com\nEND:VEVENT\nEND:VCALENDAR\n";
        let i = parse_calendar(cal).unwrap();
        assert_eq!((i.method.as_str(), i.summary.as_str(), i.start.as_str()), ("CANCEL", "Cancelada", "2027-01-12T13:00:00"));
        assert_eq!((i.organizer_name.as_str(), i.organizer_addr.as_str(), i.attendees), ("", "ana@exemplo.com", 2));
        assert_eq!(invite("DTSTART:20270112T130000Z").method, "");
    }

    #[test]
    fn data_invalida_nao_vira_convite() {
        for start in ["", "amanhã", "20271312T100000", "20270230T100000", "20270112T250000", "2027011ÃT100000", "20270112T1000"] {
            assert_eq!(parse_calendar(&calendar(&format!("DTSTART:{start}"))), None, "{start}");
        }
        assert_eq!(invite("DTSTART:20280229").start, "2028-02-29T00:00:00");
        assert_eq!(invite("DTSTART:20161231T235960Z").start, "2016-12-31T23:59:59");
    }

    #[test]
    fn calendario_ilegivel_nao_esconde_o_seguinte() {
        let ics = |name: &str, data: &str| encoded(&format!("Content-Type: text/calendar\r\nContent-Disposition: attachment; filename=\"{name}\""), data.as_bytes());
        let good = calendar("DTSTART:20270112T130000Z");
        let (_, m) = parsed(&mixed(&[ics("ruim.ics", "lixo"), ics("bom.ics", &good)]));
        assert_eq!(m.extras.invite.expect("convite").attachment, Some(m.attachments[1].index));
    }

    #[test]
    fn calendario_vazio_ou_corrompido_fica_so_como_anexo() {
        let broken: [&[u8]; 4] = [b"", b"\xff\xfe\x00lixo\x01", b"BEGIN:VCALENDAR\r\nEND:VEVENT\r\n:\r\n;;;:\r\n", b"BEGIN:VEVENT\r\nDTSTART:2027"];
        for data in broken {
            let part = encoded("Content-Type: text/calendar\r\nContent-Disposition: attachment; filename=\"a.ics\"", data);
            let (raw, m) = parsed(&mixed(&[text("oi"), part]));
            assert_eq!(m.extras.invite, None, "{data:?}");
            assert_eq!(names(&m), ["a.ics"]);
            assert_eq!(attachments::extract(&raw, m.attachments[0].index).unwrap().1, data);
        }
    }

    #[test]
    fn calendario_em_base64_quoted_printable_e_latin1() {
        let cal = calendar("DTSTART:20270112T130000Z\r\nSUMMARY:Reunião");
        let base64 = encoded("Content-Type: application/ics", cal.as_bytes());
        let quoted = format!(
            "Content-Type: text/calendar; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n{}",
            cal.replace("ã", "=C3=\r\n=A3")
        );
        let latin: Vec<u8> = cal.chars().map(|c| c as u8).collect();
        let latin = encoded("Content-Type: text/calendar; charset=iso-8859-1", &latin);
        for part in [base64, quoted, latin] {
            let (_, m) = parsed(&part);
            let i = m.extras.invite.clone().expect("convite");
            assert_eq!(i.summary, "Reunião", "{part}");
            // Calendário único e sem nome: fica na lista, com nome.
            assert_eq!(names(&m), ["convite.ics"]);
            assert_eq!(i.attachment, Some(m.attachments[0].index));
        }
    }

    #[test]
    fn ics_com_nome_toma_o_lugar_do_calendario_sem_nome() {
        let inline = format!("Content-Type: text/calendar; charset=utf-8\r\n\r\n{}", calendar("DTSTART:20270112T130000Z"));
        let pdf = encoded("Content-Type: application/pdf\r\nContent-Disposition: attachment; filename=\"a.pdf\"", b"%PDF");
        let file = encoded("Content-Type: application/octet-stream\r\nContent-Disposition: attachment; filename=\"Agenda.ICS\"", b"x");
        let (_, m) = parsed(&mixed(&[text("oi"), inline, pdf, file]));
        assert_eq!(names(&m), ["a.pdf", "Agenda.ICS"]);
        assert_eq!(m.extras.invite.unwrap().attachment, Some(m.attachments[1].index));
    }

    #[test]
    fn duas_mensagens_internas_na_ordem_e_nomes_seguros() {
        let parts = [forwarded("NF 12/2026: final.", "um"), forwarded("", "dois")];
        let (raw, m) = parsed(&mixed(&parts));
        assert_eq!(names(&m), ["NF 12_2026_ final.eml", "mensagem.eml"]);
        let got: Vec<_> = m.extras.inner.iter().map(|i| (i.subject.as_str(), i.body_text.as_str(), i.date, i.attachment)).collect();
        assert_eq!(got, [("NF 12/2026: final.", "um", 0, Some(0)), ("", "dois", 0, Some(1))]);
        assert_eq!((m.extras.inner[0].from_name.as_str(), m.extras.inner[0].from_addr.as_str()), ("Bia", "bia@exemplo.com"));
        assert_eq!(m.extras.inner[0].body_html, "");
        assert_eq!(m.body_text, "", "o corpo de fora não muda");
        for a in &m.attachments {
            assert_eq!(&attachments::extract(&raw, a.index).unwrap().0, a);
        }
    }

    #[test]
    fn so_as_cinco_primeiras_abrem_e_a_interna_da_interna_nao() {
        let deep = forwarded("fora", "Content-Type: message/rfc822\r\n\r\nSubject: dentro\r\n\r\nfundo");
        let mut parts = vec![deep];
        parts.extend((2..=7).map(|i| forwarded(&format!("m{i}"), "x")));
        let (_, m) = parsed(&mixed(&parts));
        let subjects: Vec<_> = m.extras.inner.iter().map(|i| i.subject.as_str()).collect();
        assert_eq!(subjects, ["fora", "m2", "m3", "m4", "m5"]);
        assert_eq!(m.attachments.len(), 7);
    }

    #[test]
    fn nome_longo_do_eml_cabe_no_disco() {
        let (_, m) = parsed(&forwarded(&"ç".repeat(300), "x"));
        let name = &m.attachments[0].name;
        assert!(name.len() <= 160 && name.ends_with("ç.eml"), "{name}");
    }

    #[test]
    fn interna_com_imagem_cid_vem_com_a_imagem_embutida() {
        let inner = "Content-Type: multipart/related; boundary=\"r\"\r\n\r\n\
--r\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<img src=\"cid:logo@x\">\r\n\
--r\r\nContent-Type: image/png\r\nContent-ID: <logo@x>\r\nContent-Transfer-Encoding: base64\r\n\r\niVBORw0KGgo=\r\n--r--";
        let (_, m) = parsed(&mixed(&[text("veja"), forwarded("logo", inner).replace("Subject: logo\r\n\r\n", "Subject: logo\r\n")]));
        assert_eq!(m.extras.inner[0].body_html, "<img src=\"data:image/png;base64,iVBORw0KGgo=\">");
        assert_eq!(m.body_html, "");
        assert_eq!(names(&m), ["logo.eml"]);
    }

    #[test]
    fn calendario_hostil_tem_tamanho_limitado() {
        let long = "ã".repeat(3 * 1024 * 1024);
        let attendees = "ATTENDEE:mailto:x@exemplo.com\r\n".repeat(100_000);
        // Sem `END:VEVENT`, e maior que o limite de leitura.
        let cal = format!("BEGIN:VEVENT\r\nDTSTART:20270112T130000Z\r\nSUMMARY:{}\r\n{attendees}LOCATION:{long}", &long[..2000]);
        let (_, m) = parsed(&encoded("Content-Type: text/calendar; charset=utf-8", cal.as_bytes()));
        let i = m.extras.invite.expect("convite");
        assert_eq!((i.summary.chars().count(), i.location.as_str()), (500, ""));
        assert!(i.attendees > 1000 && i.attendees < 100_000, "{}", i.attendees);
    }

    #[test]
    fn corte_do_ics_grande_nao_para_numa_dobra() {
        let mut raw = b"SUMMARY:ok\r\nDESCRIPTION:".to_vec();
        raw.resize(super::MAX_CALENDAR - 4, b'a');
        raw.extend(b"\xc3\r\n \xa3 fim\r\n");
        assert_eq!(super::capped(&raw), b"SUMMARY:ok\r\n");
    }

    #[test]
    fn corpo_de_fora_e_internas_dividem_o_mesmo_teto_de_imagens() {
        let png = |id: &str| encoded(&format!("Content-Type: image/png\r\nContent-ID: <{id}>"), &vec![1u8; 2 * 1024 * 1024 - 1024]);
        let related = |html: &str, images: &[String]| {
            let mut parts = vec![format!("Content-Type: text/html; charset=utf-8\r\n\r\n{html}")];
            parts.extend_from_slice(images);
            multipart("related", "r", &parts)
        };
        let inner = |n: u8| {
            let body = multipart("related", &format!("i{n}"), &[
                "Content-Type: text/html\r\n\r\n<img src=\"cid:in\"><img src=\"cid:in\">".to_string(),
                png("in"),
            ]);
            format!("Content-Type: message/rfc822\r\n\r\nSubject: {n}\r\n{body}")
        };
        let outer = related("<img src=\"cid:a\"><img src=\"cid:b\">", &[png("a"), png("b")]);
        let (_, m) = parsed(&mixed(&[outer, inner(1), inner(2)]));
        let count = |html: &str| html.matches("data:image/png").count();
        assert_eq!(count(&m.body_html), 2);
        // Cada cópia no HTML conta: a primeira interna (duas cópias) cabe, a segunda não.
        let inners: Vec<_> = m.extras.inner.iter().map(|i| count(&i.body_html)).collect();
        assert_eq!(inners, [2, 0]);
        let embedded = m.body_html.len() + m.extras.inner.iter().map(|i| i.body_html.len()).sum::<usize>();
        assert!(embedded < 8 * 1024 * 1024 * 4 / 3 + 4096, "{embedded}");
    }

    #[test]
    fn winmail_avisa_mesmo_com_texto_no_corpo() {
        for headers in [
            "Content-Type: application/vnd.ms-tnef",
            "Content-Type: application/MS-TNEF",
            "Content-Type: application/octet-stream\r\nContent-Disposition: attachment; filename=\"WinMail.DAT\"",
        ] {
            let (_, m) = parsed(&mixed(&[text("segue"), encoded(headers, b"tnef")]));
            assert_eq!(m.extras.notice.as_deref(), Some("tnef"), "{headers}");
            assert_eq!((m.body_text.as_str(), m.attachments.len()), ("segue", 1));
        }
        assert!(parsed(&text("nada")).1.extras.is_empty());
    }
}
