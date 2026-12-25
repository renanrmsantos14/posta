//! Esqueleto MIME: o corpo de uma mensagem grande sem baixar os anexos. Pela estrutura que o servidor declara
//! (`BODYSTRUCTURE`), pede os cabeçalhos e só as partes que o leitor usa, e remonta uma mensagem com a mesma árvore,
//! em que as partes não baixadas ficam vazias. Ela passa pelo mesmo `assemble` da mensagem inteira, então texto, imagens,
//! `index` e `part` saem iguais. O que não veio é anotado fora da mensagem (`Embed::omitted`), e não num cabeçalho dela:
//! assim quem escreve o e-mail não consegue marcar uma parte como omitida.
//!
//! Qualquer coisa fora do esperado termina em `Outcome::Whole`: quem chamou baixa a mensagem inteira.

use std::collections::{BTreeMap, HashMap};

use imap::types::Fetch;
use imap_proto::types::{BodyStructure, ContentEncoding, MessageSection, SectionPath};
use mail_parser::{MessageParser, MessagePart, PartId};

use crate::attachments::{self, Embed, Omitted};
use crate::extras::MAX_INNER;
use crate::imap_sync::assemble;
use crate::store::NewMessage;

/// Parte pequena vem sempre: custa pouco mais que os cabeçalhos dela e o tamanho sai exato.
const SMALL_PART: u64 = 4 * 1024;
/// Mensagem interna até este tamanho vem inteira e abre no leitor; maior, fica só como anexo `.eml`.
const MAX_INNER_BYTES: u64 = 1024 * 1024;
/// Acima disto não vale montar a consulta.
const MAX_PARTS: usize = 200;
/// Tamanho máximo dos itens de um `UID FETCH` (há servidor que recusa linha de comando com mais de 8 KB).
const MAX_QUERY: usize = 4000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum What {
    /// Cabeçalho da mensagem ou da mensagem interna (`HEADER`, `n.HEADER`).
    Header,
    /// Cabeçalho da parte (`n.MIME`).
    Mime,
    /// Conteúdo da parte (`n`).
    Body,
}

/// Uma seção `BODY[...]`. Caminho vazio é a própria mensagem.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Section(Vec<u32>, What);

impl Section {
    fn item(&self) -> String {
        let mut name: Vec<String> = self.0.iter().map(u32::to_string).collect();
        name.extend(match self.1 {
            What::Header => Some("HEADER".to_string()),
            What::Mime => Some("MIME".to_string()),
            What::Body => None,
        });
        format!("BODY.PEEK[{}]", name.join("."))
    }

    fn path(&self) -> SectionPath {
        let suffix = match self.1 {
            What::Header if self.0.is_empty() => return SectionPath::Full(MessageSection::Header),
            What::Header => Some(MessageSection::Header),
            What::Mime => Some(MessageSection::Mime),
            What::Body => None,
        };
        SectionPath::Part(self.0.clone(), suffix)
    }
}

/// Consultas de `UID FETCH` para as seções, cada uma dentro do limite de tamanho.
pub(crate) fn queries(sections: &[Section]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for item in sections.iter().map(Section::item) {
        match out.last_mut() {
            Some(q) if q.len() + item.len() < MAX_QUERY => {
                q.push(' ');
                q.push_str(&item);
            }
            _ => out.push(format!("(UID {item}")),
        }
    }
    out.iter_mut().for_each(|q| q.push(')'));
    out
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Take {
    Whole,
    /// Mensagem interna grande: só o cabeçalho dela, de onde sai o nome do anexo.
    InnerHeader,
    Nothing,
}

#[derive(Debug)]
struct Leaf {
    mime: String,
    octets: u64,
    omitted: Omitted,
    take: Take,
}

#[derive(Debug)]
enum Kind {
    Multi(Vec<Node>),
    Leaf(Leaf),
}

#[derive(Debug)]
struct Node {
    path: Vec<u32>,
    kind: Kind,
}

pub(crate) enum Outcome {
    Done(Box<NewMessage>),
    /// O leitor precisou de uma parte que não estava prevista: ela entrou em `missing`.
    More,
    /// Tem de vir inteira, com o motivo (vai para o log: nada da mensagem entra nele).
    Whole(&'static str),
}

/// O que baixar de uma mensagem e o que já chegou.
#[derive(Debug)]
pub(crate) struct Plan {
    root: Node,
    got: BTreeMap<Section, Vec<u8>>,
}

/// Contas da montagem do plano, na ordem do documento.
#[derive(Default)]
struct Tally {
    parts: usize,
    images: usize,
    inner: usize,
}

/// Tamanho decodificado de uma parte, a partir dos octetos que o servidor declara.
fn decoded(encoding: &ContentEncoding, octets: u64) -> Omitted {
    let (size, least) = match encoding {
        // Linhas de 76 caracteres mais a quebra, que é como quase todo mundo escreve. O mínimo aceita linhas bem
        // mais curtas.
        ContentEncoding::Base64 => ((octets - octets / 78 * 2) * 3 / 4, octets * 2 / 3),
        // O decodificado nunca é maior que os octetos (e em 7bit, 8bit e binary é igual): não sai zero nem a menos.
        ContentEncoding::QuotedPrintable => (octets, octets / 3),
        _ => (octets, octets),
    };
    Omitted { size: size as usize, least: least as usize }
}

fn is_message(mime: &str) -> bool {
    ["message/rfc822", "message/global"].iter().any(|t| mime.eq_ignore_ascii_case(t))
}

/// Cabeçalho terminado por uma linha em branco: há servidor que a deixa de fora em `n.MIME`.
fn closed_header(raw: &[u8]) -> Vec<u8> {
    let end = raw.iter().rposition(|b| !matches!(b, b'\r' | b'\n')).map_or(0, |i| i + 1);
    let blank: &[u8] = if end == 0 { b"\r\n" } else { b"\r\n\r\n" };
    [&raw[..end], blank].concat()
}

/// O `boundary` como o parser o lê no cabeçalho (e não como o servidor o devolve na estrutura).
fn boundary(header: &[u8]) -> Option<String> {
    let msg = MessageParser::default().parse_headers(header)?;
    msg.content_type()?.attribute("boundary").filter(|b| !b.is_empty()).map(str::to_string)
}

fn node(bs: &BodyStructure, path: Vec<u32>, tally: &mut Tally) -> Option<Node> {
    tally.parts += 1;
    if tally.parts > MAX_PARTS {
        return None;
    }
    let (common, other) = match bs {
        BodyStructure::Multipart { bodies, .. } => {
            let kids = bodies
                .iter()
                .zip(1..)
                .map(|(b, n)| node(b, [path.as_slice(), &[n]].concat(), tally))
                .collect::<Option<Vec<Node>>>()?;
            return Some(Node { path, kind: Kind::Multi(kids) });
        }
        BodyStructure::Basic { common, other, .. }
        | BodyStructure::Text { common, other, .. }
        | BodyStructure::Message { common, other, .. } => (common, other),
    };
    let mime = format!("{}/{}", common.ty.ty, common.ty.subtype).to_ascii_lowercase();
    let octets = u64::from(other.octets);
    let omitted = decoded(&other.transfer_encoding, octets);
    let attached = common.disposition.as_ref().is_some_and(|d| d.ty.eq_ignore_ascii_case("attachment"));
    let take = if is_message(&mime) {
        tally.inner += 1;
        let identity = !matches!(other.transfer_encoding, ContentEncoding::Base64 | ContentEncoding::QuotedPrintable);
        if octets <= SMALL_PART || (tally.inner <= MAX_INNER && octets <= MAX_INNER_BYTES) {
            Take::Whole
        } else if identity && matches!(bs, BodyStructure::Message { .. }) {
            Take::InnerHeader
        } else {
            // Interna grande e codificada: `n.HEADER` não vale para ela.
            return None;
        }
    } else if octets <= SMALL_PART || attachments::is_calendar_mime(&mime) {
        Take::Whole
    } else if attached {
        // Imagem anexada que o HTML chama por `cid:` é pedida depois, só quando acontece.
        Take::Nothing
    } else if mime == "text/plain" || mime == "text/html" {
        Take::Whole
    } else if attachments::displayable(&mime).is_some() && attachments::may_embed(tally.images, omitted.least) {
        tally.images += omitted.least;
        Take::Whole
    } else {
        Take::Nothing
    };
    Some(Node { path, kind: Kind::Leaf(Leaf { mime, octets, omitted, take }) })
}

impl Node {
    fn header(&self) -> Section {
        Section(self.path.clone(), if self.path.is_empty() { What::Header } else { What::Mime })
    }

    fn content(&self, take: Take) -> Option<Section> {
        let what = match take {
            Take::Whole => What::Body,
            Take::InnerHeader => What::Header,
            Take::Nothing => return None,
        };
        Some(Section(self.path.clone(), what))
    }

    /// Visita as folhas, na ordem do documento.
    fn leaves(&self, visit: &mut impl FnMut(&Leaf)) {
        match &self.kind {
            Kind::Multi(kids) => kids.iter().for_each(|k| k.leaves(visit)),
            Kind::Leaf(leaf) => visit(leaf),
        }
    }

    fn sections(&self, out: &mut Vec<Section>) {
        out.push(self.header());
        match &self.kind {
            Kind::Multi(kids) => kids.iter().for_each(|k| k.sections(out)),
            Kind::Leaf(leaf) => out.extend(self.content(leaf.take)),
        }
    }

    fn write(&self, got: &BTreeMap<Section, Vec<u8>>, out: &mut Vec<u8>) -> Option<()> {
        let header = got.get(&self.header())?;
        out.extend_from_slice(header);
        match &self.kind {
            Kind::Multi(kids) => {
                let boundary = boundary(header)?;
                for kid in kids {
                    out.extend(format!("--{boundary}\r\n").bytes());
                    kid.write(got, out)?;
                    out.extend(b"\r\n");
                }
                out.extend(format!("--{boundary}--\r\n").bytes());
            }
            Kind::Leaf(leaf) => {
                if let Some(section) = self.content(leaf.take) {
                    out.extend_from_slice(got.get(&section)?);
                }
            }
        }
        Some(())
    }

    /// O parser viu nesta parte o mesmo que o servidor declarou? Anota em `omitted` as que ficaram de fora.
    fn matches(&self, part: MessagePart, got: &BTreeMap<Section, Vec<u8>>, omitted: &mut HashMap<PartId, (Vec<u32>, Omitted)>) -> bool {
        let leaf = match &self.kind {
            Kind::Multi(kids) => {
                return part.is_multipart()
                    && part.children().len() == kids.len()
                    && kids.iter().zip(part.children()).all(|(k, p)| k.matches(p, got, omitted));
            }
            Kind::Leaf(leaf) => leaf,
        };
        if part.is_multipart() {
            return false;
        }
        let content = self.content(leaf.take).and_then(|s| got.get(&s)).map_or(&b""[..], Vec::as_slice);
        // Tamanho não prova integridade (o Exchange declara estimado e o Gmail diverge): só conta numa linha só, que pode
        // ter vindo vazia ou como string entre aspas, com escapes.
        let one_line = !content.iter().any(|b| matches!(b, b'\r' | b'\n'));
        if (leaf.take == Take::Whole && one_line && content.len() as u64 != leaf.octets) || part.raw_body() != content {
            return false;
        }
        if leaf.take == Take::Whole {
            return true;
        }
        omitted.insert(part.id(), (self.path.clone(), leaf.omitted));
        match leaf.take {
            Take::InnerHeader => part.is_message(),
            // Sem `Content-Type`, o padrão é texto. Tipo lido de outro jeito poderia mudar o que o leitor faz com a parte.
            _ => match part.content_type() {
                Some(_) => attachments::mime_of(&part).eq_ignore_ascii_case(&leaf.mime),
                None => leaf.mime == "text/plain",
            },
        }
    }

    fn take_whole(&mut self, path: &[u32]) {
        match &mut self.kind {
            Kind::Multi(kids) => kids.iter_mut().filter(|k| path.starts_with(&k.path)).for_each(|k| k.take_whole(path)),
            Kind::Leaf(leaf) => leaf.take = Take::Whole,
        }
    }
}

impl Plan {
    /// `None`: a mensagem tem de vir inteira (o corpo é a própria raiz, há partes demais, ou uma interna que não dá
    /// para resumir).
    pub(crate) fn new(structure: &BodyStructure) -> Option<Plan> {
        let root = node(structure, Vec::new(), &mut Tally::default())?;
        if matches!(&root.kind, Kind::Leaf(leaf) if leaf.take != Take::Nothing) {
            return None;
        }
        Some(Plan { root, got: BTreeMap::new() })
    }

    /// Octetos que deixam de ser baixados.
    pub(crate) fn saved(&self) -> u64 {
        let mut sum = 0;
        self.root.leaves(&mut |leaf| sum += if leaf.take == Take::Whole { 0 } else { leaf.octets });
        sum
    }

    /// Seções que ainda faltam.
    pub(crate) fn missing(&self) -> Vec<Section> {
        let mut all = Vec::new();
        self.root.sections(&mut all);
        all.retain(|s| !self.got.contains_key(s));
        all
    }

    /// Guarda as seções que vieram na resposta. `NIL` conta como não ter vindo, e cabeçalho vazio também: não dá para
    /// saber se a parte não tem cabeçalho ou se o servidor não soube responder.
    pub(crate) fn receive(&mut self, fetch: &Fetch) {
        for section in self.missing() {
            let Some(data) = fetch.section(&section.path()) else { continue };
            let data = match section.1 {
                What::Body => data.to_vec(),
                _ if data.is_empty() => continue,
                _ => closed_header(data),
            };
            self.got.insert(section, data);
        }
    }

    /// Remonta a mensagem com o que chegou e a interpreta.
    pub(crate) fn finish(&mut self, uid: u32, own_addr: &str) -> Outcome {
        let mut raw = Vec::new();
        if self.root.write(&self.got, &mut raw).is_none() {
            return Outcome::Whole("faltou uma seção ou o boundary");
        }
        let Some(msg) = MessageParser::default().parse(&raw) else { return Outcome::Whole("a remontada não foi lida") };
        let mut omitted = HashMap::new();
        if !self.root.matches(msg.root_part(), &self.got, &mut omitted) {
            return Outcome::Whole("a remontada não bate com a estrutura");
        }
        let mut embed = Embed::with_omitted(omitted.iter().map(|(id, (_, o))| (*id, *o)).collect());
        let message = assemble(uid, &raw, Some(&msg), false, false, 0, own_addr, &mut embed);
        if !embed.missed.is_empty() {
            // O corpo é a própria raiz: não sobra parte a pular.
            if matches!(self.root.kind, Kind::Leaf(_)) {
                return Outcome::Whole("o corpo é uma parte só");
            }
            for id in &embed.missed {
                self.root.take_whole(&omitted[id].0);
            }
            return Outcome::More;
        }
        let inner = omitted.keys().filter(|id| msg.part(**id).is_some_and(|p| p.is_message())).min();
        if let Some(inner) = inner {
            // As partes de dentro da interna não foram numeradas: `part` depois dela apontaria para outra parte.
            let shifted = message.attachments.iter().any(|a| a.part.is_some_and(|p| p > *inner));
            // Encaminhada sem texto próprio: sem a interna, o leitor e a prévia ficariam em branco.
            let blank = message.body_text.trim().is_empty() && message.body_html.is_empty();
            if shifted || blank {
                return Outcome::Whole("sem a mensagem interna o resultado mudaria");
            }
        }
        Outcome::Done(Box::new(message))
    }
}
