//! Caixa "de verdade" do servidor IMAP falso: calcula as respostas de `UID FETCH` a partir da mensagem crua.
//! As seções (`BODY[...]`) são fatias exatas dos bytes originais, com a numeração da RFC 3501, 6.4.5.
//! O divisor MIME é próprio (não usa o mail-parser), para o falso não herdar as tolerâncias do leitor testado.

use std::ops::Range;

/// Data interna de todas as mensagens (a mesma do roteiro por texto).
pub const INTERNAL_DATE: &str = "07-Nov-2026 10:00:00 -0300";

/// Uma entidade MIME: a mensagem, uma parte ou a mensagem interna de um `message/rfc822`.
struct Part {
    /// Cabeçalho, com a linha em branco que o encerra.
    header: Range<usize>,
    body: Range<usize>,
    /// Tipo e subtipo em maiúsculas.
    ctype: (String, String),
    params: Vec<(String, String)>,
    kind: Kind,
}

enum Kind {
    Leaf,
    Multi(Vec<Part>),
    Message(Box<Part>),
}

/// Fim da linha que começa em `at` (depois do `\n`, ou `end`).
fn line_end(raw: &[u8], at: usize, end: usize) -> usize {
    raw[at..end].iter().position(|&b| b == b'\n').map_or(end, |p| at + p + 1)
}

/// Onde o corpo começa: depois da primeira linha em branco (sem ela, tudo é cabeçalho).
fn body_start(raw: &[u8], start: usize, end: usize) -> usize {
    let mut at = start;
    while at < end {
        let next = line_end(raw, at, end);
        if matches!(&raw[at..next], b"\r\n" | b"\n") {
            return next;
        }
        at = next;
    }
    end
}

/// Campos do cabeçalho, cada um com as linhas de continuação (bytes originais).
fn fields(header: &[u8]) -> Vec<&[u8]> {
    let mut out: Vec<Range<usize>> = Vec::new();
    let mut at = 0;
    while at < header.len() {
        let next = line_end(header, at, header.len());
        if matches!(&header[at..next], b"\r\n" | b"\n") {
            break;
        }
        match out.last_mut() {
            Some(last) if matches!(header[at], b' ' | b'\t') => last.end = next,
            _ => out.push(at..next),
        }
        at = next;
    }
    out.into_iter().map(|r| &header[r]).collect()
}

fn field_name(field: &[u8]) -> &[u8] {
    field.split(|&b| b == b':').next().unwrap_or_default().trim_ascii()
}

/// Valor desdobrado do primeiro campo `name`, como está escrito (sem decodificar `=?...?=`).
fn header_value(header: &[u8], name: &str) -> Option<String> {
    let field = fields(header).into_iter().find(|f| field_name(f).eq_ignore_ascii_case(name.as_bytes()))?;
    let value = &field[field.iter().position(|&b| b == b':')? + 1..];
    let unfolded: Vec<u8> = value.iter().copied().filter(|&b| b != b'\r' && b != b'\n').collect();
    Some(String::from_utf8_lossy(&unfolded).trim().to_string())
}

/// Divide em `sep` fora de aspas e de `<...>`.
fn split_outside(s: &str, sep: char) -> Vec<String> {
    let mut out = vec![String::new()];
    let (mut quoted, mut angle, mut escaped) = (false, false, false);
    for c in s.chars() {
        if !escaped {
            match c {
                '"' => quoted = !quoted,
                '<' if !quoted => angle = true,
                '>' if !quoted => angle = false,
                _ => {}
            }
        }
        escaped = !escaped && quoted && c == '\\';
        if c == sep && !quoted && !angle {
            out.push(String::new());
        } else {
            out.last_mut().unwrap().push(c);
        }
    }
    out
}

fn unquote(s: &str) -> String {
    let s = s.trim();
    let Some(inner) = s.strip_prefix('"').and_then(|x| x.strip_suffix('"')) else { return s.to_string() };
    let mut out = String::new();
    let mut escaped = false;
    for c in inner.chars() {
        if c == '\\' && !escaped {
            escaped = true;
        } else {
            out.push(c);
            escaped = false;
        }
    }
    out
}

/// `valor; chave=valor; ...` → o valor e os parâmetros (chaves em maiúsculas).
fn with_params(value: &str) -> (String, Vec<(String, String)>) {
    let mut parts = split_outside(value, ';').into_iter();
    let first = parts.next().unwrap_or_default().trim().to_string();
    let params = parts
        .filter_map(|p| p.split_once('=').map(|(k, v)| (k.trim().to_ascii_uppercase(), unquote(v))))
        .collect();
    (first, params)
}

fn parse(raw: &[u8], start: usize, end: usize, default: (&str, &str)) -> Part {
    let split = body_start(raw, start, end);
    let header = &raw[start..split];
    let declared = header_value(header, "Content-Type").and_then(|v| {
        let (ty, params) = with_params(&v);
        let (t, s) = ty.split_once('/')?;
        let ctype = (t.trim().to_ascii_uppercase(), s.trim().to_ascii_uppercase());
        // Multipart sem `boundary` é `Content-Type` inválido: vale o padrão.
        (ctype.0 != "MULTIPART" || params.iter().any(|(k, _)| k == "BOUNDARY")).then_some((ctype, params))
    });
    let (ctype, params) = declared.unwrap_or_else(|| {
        let charset = if default.0 == "TEXT" { vec![("CHARSET".into(), "us-ascii".into())] } else { Vec::new() };
        ((default.0.into(), default.1.into()), charset)
    });
    let identity = header_value(header, "Content-Transfer-Encoding")
        .is_none_or(|e| ["7bit", "8bit", "binary"].iter().any(|x| e.eq_ignore_ascii_case(x)));
    let boundary = params.iter().find(|(k, _)| k == "BOUNDARY").map(|(_, v)| v.clone());
    let kind = match (ctype.0.as_str(), ctype.1.as_str(), boundary) {
        ("MULTIPART", sub, Some(b)) => {
            let child = if sub == "DIGEST" { ("MESSAGE", "RFC822") } else { ("TEXT", "PLAIN") };
            let mut parts: Vec<Part> =
                split_parts(raw, split, end, &b).into_iter().map(|r| parse(raw, r.start, r.end, child)).collect();
            // Sem nenhum delimitador: uma parte vazia, para a estrutura continuar válida (exige ao menos uma).
            if parts.is_empty() {
                parts.push(parse(raw, end, end, child));
            }
            Kind::Multi(parts)
        }
        ("MESSAGE", "RFC822", _) if identity => Kind::Message(Box::new(parse(raw, split, end, ("TEXT", "PLAIN")))),
        _ => Kind::Leaf,
    };
    Part { header: start..split, body: split..end, ctype, params, kind }
}

/// Trechos entre os delimitadores `--boundary`. A quebra de linha antes do delimitador é dele, não da parte.
fn split_parts(raw: &[u8], start: usize, end: usize, boundary: &str) -> Vec<Range<usize>> {
    let delimiter = format!("--{boundary}").into_bytes();
    let mut out = Vec::new();
    let mut open: Option<usize> = None;
    let mut at = start;
    while at < end {
        let next = line_end(raw, at, end);
        if let Some(rest) = raw[at..next].strip_prefix(delimiter.as_slice()) {
            let rest = rest.trim_ascii_end();
            if rest.is_empty() || rest == b"--" {
                if let Some(from) = open {
                    let part = &raw[from..at];
                    let part = part.strip_suffix(b"\n").map_or(part, |p| p.strip_suffix(b"\r").unwrap_or(p));
                    out.push(from..from + part.len());
                }
                if rest == b"--" {
                    return out;
                }
                open = Some(next);
            }
        }
        at = next;
    }
    out.extend(open.map(|from| from..end));
    out
}

fn root(raw: &[u8]) -> Part {
    parse(raw, 0, raw.len(), ("TEXT", "PLAIN"))
}

/// Parte `path` de uma mensagem (a de topo ou a interna de um `message/rfc822`).
fn in_message<'a>(message: &'a Part, path: &[u32]) -> Option<&'a Part> {
    match &message.kind {
        Kind::Multi(_) => descend(message, path),
        // Mensagem sem multipart: o corpo dela é a parte 1.
        _ if path.first() == Some(&1) => descend(message, &path[1..]),
        _ => None,
    }
}

fn descend<'a>(part: &'a Part, path: &[u32]) -> Option<&'a Part> {
    let Some((&n, rest)) = path.split_first() else { return Some(part) };
    match &part.kind {
        Kind::Multi(parts) => descend(parts.get((n as usize).checked_sub(1)?)?, rest),
        Kind::Message(inner) => in_message(inner, path),
        Kind::Leaf => None,
    }
}

/// O que vem depois dos números é algo que o falso sabe responder? `NIL` fica só para parte inexistente.
fn known_section(name: &str) -> bool {
    let spec: Vec<&str> = name.split('.').skip_while(|x| x.parse::<u32>().is_ok()).collect();
    match spec.join(".").as_str() {
        "" | "HEADER" | "TEXT" => true,
        "MIME" => name != "MIME",
        s => s.starts_with("HEADER.FIELDS (") && s.ends_with(')'),
    }
}

/// Bytes de `BODY[section]`; `None` = seção que não existe (o servidor responde `NIL`).
pub fn section(raw: &[u8], section: &str) -> Option<Vec<u8>> {
    let root = root(raw);
    let up = section.to_ascii_uppercase();
    let numbers: Vec<u32> = up.split('.').map_while(|x| x.parse().ok()).collect();
    let text = up.split('.').skip(numbers.len()).collect::<Vec<_>>().join(".");
    let part = if numbers.is_empty() { &root } else { in_message(&root, &numbers)? };
    // HEADER e TEXT depois de um número só valem para message/rfc822: falam da mensagem interna.
    let message = match &part.kind {
        _ if numbers.is_empty() => Some(part),
        Kind::Message(inner) => Some(&**inner),
        _ => None,
    };
    let range = match text.as_str() {
        "" if numbers.is_empty() => 0..raw.len(),
        "" => part.body.clone(),
        "MIME" if !numbers.is_empty() => part.header.clone(),
        "HEADER" => message?.header.clone(),
        "TEXT" => message?.body.clone(),
        other => {
            let list = other.strip_prefix("HEADER.FIELDS (")?.strip_suffix(')')?;
            let wanted: Vec<&str> = list.split_whitespace().map(|x| x.trim_matches('"')).collect();
            let mut out = Vec::new();
            for f in fields(&raw[message?.header.clone()]) {
                if wanted.iter().any(|w| field_name(f).eq_ignore_ascii_case(w.as_bytes())) {
                    out.extend_from_slice(f);
                }
            }
            out.extend_from_slice(b"\r\n");
            return Some(out);
        }
    };
    Some(raw[range].to_vec())
}

/// String IMAP: entre aspas quando dá; com acento ou quebra de linha, literal.
fn string(s: &str) -> String {
    if s.bytes().all(|b| (0x20..0x7f).contains(&b)) {
        format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
    } else {
        format!("{{{}}}\r\n{s}", s.len())
    }
}

fn nstring(s: Option<String>) -> String {
    s.map_or("NIL".into(), |s| string(&s))
}

fn param_list(params: &[(String, String)]) -> String {
    if params.is_empty() {
        return "NIL".into();
    }
    let pairs: Vec<String> = params.iter().map(|(k, v)| format!("{} {}", string(k), string(v))).collect();
    format!("({})", pairs.join(" "))
}

fn disposition(header: &[u8]) -> String {
    match header_value(header, "Content-Disposition") {
        Some(v) => {
            let (ty, params) = with_params(&v);
            format!("({} {})", string(&ty.to_ascii_lowercase()), param_list(&params))
        }
        None => "NIL".into(),
    }
}

/// Lista de endereços do ENVELOPE (sem grupos, que as mensagens de teste não usam).
fn addresses(header: &[u8], name: &str) -> String {
    let Some(value) = header_value(header, name) else { return "NIL".into() };
    let list: Vec<String> = split_outside(&value, ',')
        .iter()
        .filter(|a| !a.trim().is_empty())
        .map(|a| {
            let (display, addr) = match a.split_once('<') {
                Some((d, rest)) => (Some(unquote(d)).filter(|d| !d.is_empty()), rest.split('>').next().unwrap_or("")),
                None => (None, a.as_str()),
            };
            let (mailbox, host) = addr.trim().split_once('@').unwrap_or((addr.trim(), ""));
            format!("({} NIL {} {})", nstring(display), string(mailbox), string(host))
        })
        .collect();
    if list.is_empty() {
        "NIL".into()
    } else {
        format!("({})", list.concat())
    }
}

fn envelope(header: &[u8]) -> String {
    let or_from = |name: &str| match addresses(header, name) {
        a if a == "NIL" => addresses(header, "From"),
        a => a,
    };
    format!(
        "({} {} {} {} {} {} {} {} {} {})",
        nstring(header_value(header, "Date")),
        nstring(header_value(header, "Subject")),
        addresses(header, "From"),
        or_from("Sender"),
        or_from("Reply-To"),
        addresses(header, "To"),
        addresses(header, "Cc"),
        addresses(header, "Bcc"),
        nstring(header_value(header, "In-Reply-To")),
        nstring(header_value(header, "Message-ID")),
    )
}

fn structure(raw: &[u8], p: &Part, skew: i64) -> String {
    let header = &raw[p.header.clone()];
    let ty = format!("{} {}", string(&p.ctype.0), string(&p.ctype.1));
    if let Kind::Multi(parts) = &p.kind {
        let children: String = parts.iter().map(|c| structure(raw, c, skew)).collect();
        return format!("({children} {} {} {} NIL NIL)", string(&p.ctype.1), param_list(&p.params), disposition(header));
    }
    let encoding = header_value(header, "Content-Transfer-Encoding").unwrap_or_else(|| "7BIT".into());
    let multiline = raw[p.body.clone()].contains(&b'\n');
    let skew_here = if p.ctype.0 == "TEXT" && multiline { skew } else { 0 };
    let octets = (p.body.len() as i64 + skew_here).max(0);
    let fields = format!(
        "{} {} {} {} {}",
        param_list(&p.params),
        nstring(header_value(header, "Content-ID")),
        nstring(header_value(header, "Content-Description")),
        string(&encoding.to_ascii_uppercase()),
        octets
    );
    let lines = raw[p.body.clone()].iter().filter(|&&b| b == b'\n').count();
    let middle = match &p.kind {
        Kind::Message(inner) => format!(" {} {} {lines}", envelope(&raw[inner.header.clone()]), structure(raw, inner, skew)),
        _ if p.ctype.0 == "TEXT" => format!(" {lines}"),
        _ => String::new(),
    };
    format!("({ty} {fields}{middle} NIL {} NIL NIL)", disposition(header))
}

/// Itens da consulta: o primeiro grupo entre parênteses (ou o item solto), sem os modificadores depois dele.
fn items(query: &str) -> Vec<String> {
    let grouped = query.starts_with('(');
    let mut out = vec![String::new()];
    let mut square = 0;
    for c in query.chars().skip(usize::from(grouped)) {
        match c {
            '[' => square += 1,
            ']' => square -= 1,
            // Os parênteses de `HEADER.FIELDS (...)` ficam dentro dos colchetes.
            ')' if square == 0 => break,
            ' ' if square == 0 => {
                if !grouped {
                    break;
                }
                out.push(String::new());
                continue;
            }
            _ => {}
        }
        out.last_mut().unwrap().push(c);
    }
    out.retain(|x| !x.is_empty());
    out
}

/// Jeitos de um servidor fugir do esperado.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fault {
    /// `NIL` no lugar da seção.
    Nil(&'static str),
    /// Literal vazio no lugar da seção.
    Empty(&'static str),
    /// `n.MIME` sem a linha em branco do fim.
    OpenMime,
    /// Não devolve `BODYSTRUCTURE` nem `RFC822.SIZE`.
    NoStructure,
    /// Responde NO ou BAD à consulta que contém o texto.
    Refuse(&'static str, &'static str),
    /// Linha ilegível no lugar de qualquer seção com número.
    Garbage,
    /// A mensagem é apagada logo depois do pedido de estrutura.
    Vanish,
    /// Uma linha `FETCH` para cada item.
    Split,
    /// Outro conteúdo no lugar da seção: o que ela traz não é o que a estrutura declarou.
    Tamper(&'static str, &'static str),
    /// `octets` errados (a mais ou a menos) nas partes de texto com mais de uma linha, como um tamanho estimado.
    Octets(i64),
}

/// Uma linha `* n FETCH (...)` pronta.
pub struct Reply {
    pub bytes: Vec<u8>,
    /// Bytes de literal de `BODY[...]` nesta linha (o conteúdo baixado; strings da estrutura não contam).
    pub literal: u64,
    /// Pediu `BODY[...]` sem `.PEEK`: o servidor marca a mensagem como lida.
    pub marks_seen: bool,
}

/// Monta a resposta de uma mensagem. `Err` = item que o servidor falso não sabe responder.
#[allow(clippy::too_many_arguments)]
pub fn fetch(raw: &[u8], seq: usize, uid: u32, seen: bool, modseq: Option<u64>, query: &str, no_space: bool, fault: Option<Fault>) -> Result<Reply, String> {
    let mut bytes = format!("* {seq} FETCH (UID {uid}").into_bytes();
    let (mut literal, mut marks_seen) = (0u64, false);
    for item in items(query) {
        let up = item.to_ascii_uppercase();
        if fault == Some(Fault::Split) && up != "UID" {
            bytes.extend(format!(")\r\n* {seq} FETCH (UID {uid}").bytes());
        }
        match up.as_str() {
            "RFC822.SIZE" | "BODYSTRUCTURE" if fault == Some(Fault::NoStructure) => {}
            "UID" | "MODSEQ" => {}
            "FLAGS" => bytes.extend(format!(" FLAGS ({})", if seen { "\\Seen" } else { "" }).bytes()),
            "INTERNALDATE" => bytes.extend(format!(" INTERNALDATE \"{INTERNAL_DATE}\"").bytes()),
            "RFC822.SIZE" => bytes.extend(format!(" RFC822.SIZE {}", raw.len()).bytes()),
            "BODYSTRUCTURE" => {
                let skew = match fault {
                    Some(Fault::Octets(n)) => n,
                    _ => 0,
                };
                bytes.extend(format!(" BODYSTRUCTURE {}", structure(raw, &root(raw), skew)).bytes());
            }
            _ => {
                let rest = up.strip_prefix("BODY.PEEK[").or_else(|| {
                    marks_seen = true;
                    up.strip_prefix("BODY[")
                });
                let (name, partial) = rest
                    .and_then(|r| r.rsplit_once(']'))
                    .filter(|(name, _)| known_section(name))
                    .ok_or_else(|| item.clone())?;
                if fault == Some(Fault::Garbage) && name.starts_with(|c: char| c.is_ascii_digit()) {
                    bytes.extend(b" BODY[ {{ ilegivel");
                    continue;
                }
                let mut data = section(raw, name);
                match fault {
                    Some(Fault::Nil(n)) if n == name => data = None,
                    Some(Fault::Empty(n)) if n == name => data = Some(Vec::new()),
                    Some(Fault::Tamper(n, other)) if n == name => data = Some(other.as_bytes().to_vec()),
                    Some(Fault::OpenMime) if name.ends_with("MIME") => {
                        data = data.map(|d| d.strip_suffix(b"\r\n\r\n").map(|d| [d, b"\r\n"].concat()).unwrap_or(d));
                    }
                    _ => {}
                }
                let mut origin = String::new();
                if !partial.is_empty() {
                    let range = partial.strip_prefix('<').and_then(|x| x.strip_suffix('>')).and_then(|x| x.split_once('.'));
                    let (start, len) = range
                        .and_then(|(a, b)| Some((a.parse::<usize>().ok()?, b.parse::<usize>().ok()?)))
                        .ok_or_else(|| item.clone())?;
                    origin = format!("<{start}>");
                    data = data.map(|d| d[start.min(d.len())..start.saturating_add(len).min(d.len())].to_vec());
                }
                let space = if no_space && !origin.is_empty() { "" } else { " " };
                bytes.extend(format!(" BODY[{name}]{origin}{space}").bytes());
                match data {
                    Some(d) => {
                        literal += d.len() as u64;
                        bytes.extend(format!("{{{}}}\r\n", d.len()).bytes());
                        bytes.extend(d);
                    }
                    None => bytes.extend(b"NIL"),
                }
            }
        }
    }
    if let Some(m) = modseq {
        bytes.extend(format!(" MODSEQ ({m})").bytes());
    }
    bytes.extend(b")\r\n");
    Ok(Reply { bytes, literal, marks_seen })
}
