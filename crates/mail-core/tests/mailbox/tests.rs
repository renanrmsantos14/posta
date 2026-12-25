//! Provas da caixa "de verdade": estrutura, seções, contadores e a linha de base de bytes ao abrir um e-mail.

use super::*;
use crate::mailbox::section;
use imap::types::Fetch;
use imap_proto::types::{BodyStructure, MessageSection, SectionPath};
use mail_parser::{MessageParser, MessagePart};

/// Servidor no modo de caixa de verdade, com as mensagens na INBOX (UIDs 1, 2, ...).
pub(super) fn caixa(raws: &[&[u8]]) -> (ImapAccount, Shared) {
    let (acc, srv, _) = start("IDLE");
    {
        let mut s = srv.lock().unwrap();
        s.real = true;
        for raw in raws {
            s.add_raw("INBOX", raw.to_vec());
        }
    }
    (acc, srv)
}

/// Sessão IMAP crua, já com a INBOX selecionada.
fn session(acc: &ImapAccount) -> imap::Session<imap::Connection> {
    let mut s = common::session(acc);
    s.select("INBOX").unwrap();
    s
}

/// As 23 fixtures de `fixtures/tipos`, em ordem.
pub(super) fn fixtures() -> Vec<(String, Vec<u8>)> {
    let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/tipos");
    let mut out: Vec<(String, Vec<u8>)> = std::fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|x| x == "eml"))
        .map(|p| (p.file_name().unwrap().to_string_lossy().into_owned(), std::fs::read(&p).unwrap()))
        .collect();
    out.sort();
    assert_eq!(out.len(), 23);
    out
}

fn fixture(prefix: &str) -> Vec<u8> {
    fixtures().into_iter().find(|(n, _)| n.starts_with(prefix)).unwrap().1
}

fn part_path(path: &[u32], suffix: Option<MessageSection>) -> SectionPath {
    SectionPath::Part(path.to_vec(), suffix)
}

fn name_of(path: &[u32]) -> String {
    path.iter().map(u32::to_string).collect::<Vec<_>>().join(".")
}

fn children<'a>(bs: &'a BodyStructure<'a>) -> Option<(&'a [BodyStructure<'a>], &'a str)> {
    let BodyStructure::Multipart { common, bodies, .. } = bs else { return None };
    let boundary = common.ty.params.as_ref()?.iter().find(|(k, _)| k.eq_ignore_ascii_case("boundary"))?;
    Some((bodies, boundary.1.as_ref()))
}

/// Itens do FETCH que trazem as partes de um multipart (`.MIME` de cada uma e o conteúdo das folhas).
fn wanted(bs: &BodyStructure, path: &[u32], out: &mut Vec<String>) {
    let Some((bodies, _)) = children(bs) else { return };
    for (i, child) in bodies.iter().enumerate() {
        let p = [path, &[i as u32 + 1]].concat();
        out.push(format!("BODY.PEEK[{}.MIME]", name_of(&p)));
        if children(child).is_none() {
            out.push(format!("BODY.PEEK[{}]", name_of(&p)));
        }
        wanted(child, &p, out);
    }
}

/// Recoloca os delimitadores em volta das seções baixadas.
fn rebuild(bs: &BodyStructure, f: &Fetch, path: &[u32], out: &mut Vec<u8>) {
    let Some((bodies, boundary)) = children(bs) else {
        out.extend_from_slice(f.section(&part_path(path, None)).unwrap());
        return;
    };
    for (i, child) in bodies.iter().enumerate() {
        let p = [path, &[i as u32 + 1]].concat();
        out.extend(format!("--{boundary}\r\n").bytes());
        out.extend_from_slice(f.section(&part_path(&p, Some(MessageSection::Mime))).unwrap());
        rebuild(child, f, &p, out);
        out.extend(b"\r\n");
    }
    out.extend(format!("--{boundary}--\r\n").bytes());
}

/// (tipo, corpo decodificado) de cada parte, na ordem da árvore.
fn leaves(raw: &[u8]) -> Vec<(String, Vec<u8>)> {
    fn walk(p: MessagePart, out: &mut Vec<(String, Vec<u8>)>) {
        let ty = p.content_type().map(|c| format!("{}/{}", c.ctype(), c.subtype().unwrap_or(""))).unwrap_or_default();
        let multipart = matches!(p.kind(), mail_parser::PartKind::Multipart);
        out.push((ty, if multipart { Vec::new() } else { p.decoded().into_owned() }));
        for child in p.children() {
            walk(child, out);
        }
    }
    let msg = MessageParser::default().parse(raw).unwrap();
    let mut out = Vec::new();
    walk(msg.root_part(), &mut out);
    out
}

#[test]
fn estrutura_das_fixtures_da_a_lista_de_anexos_esperada() {
    // (nome, tipo, octetos codificados) do que o app lista a partir só da estrutura.
    let expected = |name: &str| -> Vec<(&'static str, &'static str, u64)> {
        match &name[..2] {
            "10" => vec![("invite.ics", "application/ics", 648)],
            "12" => vec![("original.eml", "message/rfc822", 364)],
            "23" => vec![("winmail.dat", "application/ms-tnef", 7014)],
            // Sem anexo na estrutura: texto sem disposição (11, 16), imagens `inline` (05, 07, 08, 09, 22) e a
            // assinatura de `multipart/signed` (15), que é parte técnica.
            _ => Vec::new(),
        }
    };
    // Um cabeçalho longo na frente faz toda mensagem passar dos 8 KB: a sync fica só com o início e monta
    // os anexos pelo BODYSTRUCTURE (`structure_attachments`), sem mudar a árvore MIME.
    let pad = format!("X-Enchimento: x{}\r\n", "\r\n xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx".repeat(250));
    let all = fixtures();
    let padded: Vec<Vec<u8>> = all.iter().map(|(_, raw)| [pad.as_bytes(), raw].concat()).collect();
    let (acc, _srv) = caixa(&padded.iter().map(Vec::as_slice).collect::<Vec<_>>());
    let mut store = Store::open_in_memory().unwrap();
    let r = imap_sync::sync_mailbox(&acc, &mut store, "INBOX", None).unwrap();
    assert_eq!(r.fetched, 23);
    assert_eq!(r.delta.inserted.len(), 23);
    for id in r.delta.inserted {
        let m = store.get(id).unwrap().unwrap();
        let name = &all[m.summary.uid as usize - 1].0;
        assert!(!m.body_loaded, "{name}");
        let got: Vec<(&str, &str, u64)> =
            m.attachments.iter().map(|a| (a.name.as_str(), a.mime.as_str(), a.size)).collect();
        assert_eq!(got, expected(name), "{name}");
    }
}

#[test]
fn secoes_das_fixtures_remontam_a_mesma_mensagem() {
    let all = fixtures();
    let (acc, _srv) = caixa(&all.iter().map(|(_, r)| r.as_slice()).collect::<Vec<_>>());
    let mut s = session(&acc);
    for (i, (name, original)) in all.iter().enumerate() {
        let uid = (i + 1).to_string();
        let first = s.uid_fetch(&uid, "(RFC822.SIZE BODYSTRUCTURE)").unwrap();
        let first = first.iter().next().unwrap();
        assert_eq!(first.size, Some(original.len() as u32), "{name}");
        let bs = first.bodystructure().unwrap_or_else(|| panic!("{name}: estrutura"));
        let mut items = vec!["BODY.PEEK[HEADER]".to_string()];
        if children(bs).is_some() {
            wanted(bs, &[], &mut items);
        } else {
            items.push("BODY.PEEK[1]".into());
        }
        let got = s.uid_fetch(&uid, format!("({})", items.join(" "))).unwrap();
        let got = got.iter().next().unwrap();
        let mut built = got.header().unwrap().to_vec();
        let root: &[u32] = if children(bs).is_some() { &[] } else { &[1] };
        rebuild(bs, got, root, &mut built);
        let (a, b) = (leaves(original), leaves(&built));
        assert_eq!(a.len(), b.len(), "{name}: número de partes");
        for (x, y) in a.iter().zip(&b) {
            assert_eq!(x.0, y.0, "{name}: tipo");
            assert!(x.1 == y.1, "{name}: corpo de {} ({} x {} bytes)", x.0, x.1.len(), y.1.len());
        }
    }
}

#[test]
fn corpo_inteiro_e_parcial_saem_byte_a_byte() {
    let raw = fixture("17");
    let (acc, _srv) = caixa(&[&raw]);
    let mut s = session(&acc);
    let full = s.uid_fetch("1", "(BODY.PEEK[])").unwrap();
    assert!(full.iter().next().unwrap().body() == Some(&raw[..]));
    let part = s.run_command_and_read_response("UID FETCH 1 (BODY.PEEK[]<0.8192>)").unwrap();
    let head = b"* 1 FETCH (UID 1 BODY[]<0> {8192}\r\n";
    assert!(part.starts_with(head), "{}", String::from_utf8_lossy(&part[..60]));
    assert!(part[head.len()..head.len() + 8192] == raw[..8192]);
    assert_eq!(&part[head.len() + 8192..], b")\r\n");
    // Além do fim: literal vazio, com a origem pedida.
    let past = s.run_command_and_read_response("UID FETCH 1 (BODY.PEEK[]<999999.10>)").unwrap();
    assert!(past.starts_with(b"* 1 FETCH (UID 1 BODY[]<999999> {0}\r\n)\r\n"), "{}", String::from_utf8_lossy(&past));
}

#[test]
fn sync_na_caixa_de_verdade_grava_o_mesmo_que_o_roteiro_por_texto() {
    let raws = [fixture("05"), fixture("06"), fixture("10")];
    let stored = |real: bool| {
        let (acc, srv) = caixa(&raws.iter().map(Vec::as_slice).collect::<Vec<_>>());
        srv.lock().unwrap().real = real;
        let mut store = Store::open_in_memory().unwrap();
        let r = imap_sync::sync_mailbox(&acc, &mut store, "INBOX", None).unwrap();
        assert_eq!(r.fetched, 3, "real={real}");
        r.delta.inserted.iter().map(|id| serde_json::to_value(store.get(*id).unwrap().unwrap()).unwrap()).collect::<Vec<_>>()
    };
    let (text, real) = (stored(false), stored(true));
    assert_eq!(real, text);
    assert!(real.iter().all(|m| m["body_loaded"] == true));
}

#[test]
fn abrir_mensagem_com_anexo_grande_nao_baixa_o_anexo() {
    use base64::Engine;
    const SIZE: usize = 10 * 1024 * 1024;
    let data = base64::engine::general_purpose::STANDARD.encode(vec![7u8; SIZE]);
    let wrapped: Vec<&str> = data.as_bytes().chunks(76).map(|c| std::str::from_utf8(c).unwrap()).collect();
    let raw = format!(
        "From: Ana <ana@exemplo.com>\r\nTo: eu@exemplo.com\r\nSubject: Planilha\r\nMIME-Version: 1.0\r\n\
         Content-Type: multipart/mixed; boundary=\"m\"\r\n\r\n\
         --m\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nSegue a planilha.\r\n\
         --m\r\nContent-Type: application/octet-stream\r\nContent-Disposition: attachment; filename=\"dados.bin\"\r\n\
         Content-Transfer-Encoding: base64\r\n\r\n{}\r\n--m--\r\n",
        wrapped.join("\r\n")
    )
    .into_bytes();
    let (acc, srv) = caixa(&[&raw, &raw]);
    let mut store = Store::open_in_memory().unwrap();
    let hub = Hub::new();
    let r = hub.with(&acc, Kind::Cmd, |l| imap_sync::sync_on(l, &acc, &mut store, "INBOX", None)).unwrap();
    {
        // A sync só pega o início de cada uma.
        let mut s = srv.lock().unwrap();
        assert_eq!((s.literal_bytes_of(1), s.literal_bytes_of(2), s.literal_bytes()), (8192, 8192, 16384));
        s.reset_counters();
    }
    let mut ids = r.delta.inserted.clone();
    ids.sort_by_key(|id| store.get(*id).unwrap().unwrap().summary.uid);
    assert!(imap_sync::load_body(&hub, &acc, &mut store, ids[0]).unwrap());
    {
        let s = srv.lock().unwrap();
        let got = s.literal_bytes_of(1);
        println!("anexo de 10 MB: inteira {} x leve {got}", raw.len());
        assert!(got > 0 && got * 20 < raw.len() as u64, "{got} de {}", raw.len());
        assert_eq!((s.literal_bytes_of(2), s.count("SELECT"), s.count("UID FETCH")), (0, 1, 2), "{:?}", s.log);
    }
    let m = store.get(ids[0]).unwrap().unwrap();
    assert!(m.body_loaded);
    assert_eq!(m.body_text.trim(), "Segue a planilha.");
    let [a] = m.attachments.as_slice() else { panic!("{:?}", m.attachments) };
    assert_eq!((a.name.as_str(), a.mime.as_str()), ("dados.bin", "application/octet-stream"));
    assert!(a.size.abs_diff(SIZE as u64) * 100 <= SIZE as u64, "{}", a.size);
    // Salvar continua pedindo a mensagem inteira, e o `index` gravado acha o arquivo.
    let (_, saved) = mail_core::attachments::extract(&raw, a.index).unwrap();
    assert!(saved == vec![7u8; SIZE]);
    // A segunda abertura reaproveita a pasta selecionada.
    assert!(imap_sync::load_body(&hub, &acc, &mut store, ids[1]).unwrap());
    assert_eq!(asked(&srv), (1, 4));
    assert!(!cmds(&srv).iter().any(|c| c.contains("BODY.PEEK[]")), "{:?}", cmds(&srv));
}

#[test]
fn mensagem_sem_multipart_tem_a_parte_1() {
    let raw = b"Subject: s\r\nContent-Type: text/plain\r\n\r\ncorpo\r\nfim\r\n";
    assert_eq!(section(raw, "1").unwrap(), b"corpo\r\nfim\r\n");
    assert_eq!(section(raw, "TEXT").unwrap(), b"corpo\r\nfim\r\n");
    assert_eq!(section(raw, "1.MIME").unwrap(), section(raw, "HEADER").unwrap());
    assert_eq!(section(raw, "1.MIME").unwrap(), b"Subject: s\r\nContent-Type: text/plain\r\n\r\n");
    assert_eq!(section(raw, "HEADER.FIELDS (SUBJECT)").unwrap(), b"Subject: s\r\n\r\n");
}

#[test]
fn multipart_de_tres_niveis() {
    let raw = b"Content-Type: multipart/mixed; boundary=a\r\n\r\npreambulo\r\n\
--a\r\nContent-Type: multipart/related; boundary=b\r\n\r\n\
--b\r\nContent-Type: multipart/alternative; boundary=c\r\n\r\n\
--c\r\nContent-Type: text/plain\r\n\r\num\r\n\
--c\r\nContent-Type: text/html\r\n\r\n<p>dois</p>\r\n\
--c--\r\n\
--b\r\nContent-Type: image/png\r\n\r\ntres\r\n\
--b--\r\n\
--a--\r\nepilogo\r\n";
    assert_eq!(section(raw, "1.1.1").unwrap(), b"um");
    assert_eq!(section(raw, "1.1.2").unwrap(), b"<p>dois</p>");
    assert_eq!(section(raw, "1.1.2.MIME").unwrap(), b"Content-Type: text/html\r\n\r\n");
    assert_eq!(section(raw, "1.2").unwrap(), b"tres");
    assert!(section(raw, "1.1").unwrap().ends_with(b"--c--"));
    assert_eq!(section(raw, "1.1.MIME").unwrap(), b"Content-Type: multipart/alternative; boundary=c\r\n\r\n");
}

#[test]
fn parte_vazia() {
    let raw: &[u8] = b"Content-Type: multipart/mixed; boundary=a\r\n\r\n\
--a\r\nContent-Type: text/plain\r\n\r\n\r\n\
--a\r\n\
--a\r\n\r\nx\r\n--a--\r\n";
    assert_eq!(section(raw, "1").unwrap(), b"");
    assert_eq!(section(raw, "2").unwrap(), b"");
    assert_eq!(section(raw, "2.MIME").unwrap(), b"");
    assert_eq!(section(raw, "3").unwrap(), b"x");
    let (acc, _srv) = caixa(&[raw]);
    let mut s = session(&acc);
    let got = s.uid_fetch("1", "(BODYSTRUCTURE BODY.PEEK[1] BODY.PEEK[2.MIME])").unwrap();
    let got = got.iter().next().unwrap();
    assert_eq!(children(got.bodystructure().unwrap()).unwrap().0.len(), 3);
    assert_eq!(got.section(&part_path(&[1], None)), Some(&b""[..]));
    assert_eq!(got.section(&part_path(&[2], Some(MessageSection::Mime))), Some(&b""[..]));
}

#[test]
fn message_rfc822_tem_header_text_e_partes_internas() {
    // Interna sem multipart (fixture 13): 1.1 é o corpo dela.
    let raw = fixture("13");
    let header = section(&raw, "1.HEADER").unwrap();
    let text = section(&raw, "1.TEXT").unwrap();
    assert!(header.ends_with(b"\r\n\r\n") && !text.is_empty());
    assert_eq!(section(&raw, "1").unwrap(), [&header[..], &text].concat());
    assert_eq!(section(&raw, "1.1").unwrap(), text);
    assert_eq!(section(&raw, "1.1.MIME").unwrap(), header);
    assert!(section(&raw, "1.MIME").unwrap().starts_with(b"Content-Type: message/rfc822"));

    // Interna com multipart: 2.1 e 2.2 são os filhos dela.
    let raw: &[u8] = b"Content-Type: multipart/mixed; boundary=a\r\n\r\n\
--a\r\nContent-Type: text/plain\r\n\r\ncapa\r\n\
--a\r\nContent-Type: message/rfc822\r\n\r\n\
Subject: Interna\r\nFrom: Jos\xc3\xa9 <jose@exemplo.com>\r\nContent-Type: multipart/alternative; boundary=b\r\n\r\n\
--b\r\nContent-Type: text/plain\r\n\r\ntexto\r\n\
--b\r\nContent-Type: text/html\r\n\r\n<b>html</b>\r\n\
--b--\r\n\
--a--\r\n";
    assert!(section(raw, "2.HEADER").unwrap().starts_with(b"Subject: Interna\r\n"));
    assert!(section(raw, "2.TEXT").unwrap().starts_with(b"--b\r\n"));
    assert_eq!(section(raw, "2.1").unwrap(), b"texto");
    assert_eq!(section(raw, "2.2").unwrap(), b"<b>html</b>");
    assert_eq!(section(raw, "2.2.MIME").unwrap(), b"Content-Type: text/html\r\n\r\n");
    let (acc, _srv) = caixa(&[raw]);
    let mut s = session(&acc);
    let got = s.uid_fetch("1", "(BODYSTRUCTURE BODY.PEEK[2.HEADER] BODY.PEEK[2.2])").unwrap();
    let got = got.iter().next().unwrap();
    let Some((bodies, _)) = children(got.bodystructure().unwrap()) else { panic!("multipart") };
    let BodyStructure::Message { envelope, body, .. } = &bodies[1] else { panic!("{:?}", bodies[1]) };
    assert_eq!(envelope.subject.as_deref(), Some(&b"Interna"[..]));
    let from = &envelope.from.as_ref().unwrap()[0];
    assert_eq!((from.name.as_deref(), from.mailbox.as_deref()), (Some("José".as_bytes()), Some(&b"jose"[..])));
    assert_eq!(children(body).unwrap().0.len(), 2);
    assert!(got.section(&part_path(&[2], Some(MessageSection::Header))).unwrap().starts_with(b"Subject: Interna"));
}

#[test]
fn multipart_sem_boundary_vira_texto() {
    let (acc, _srv) = caixa(&[b"Content-Type: multipart/mixed\r\n\r\nsolto\r\n"]);
    let got = session(&acc).uid_fetch("1", "(BODYSTRUCTURE)").unwrap();
    let got = got.iter().next().unwrap();
    assert!(matches!(got.bodystructure(), Some(BodyStructure::Text { .. })));
}

#[test]
fn limite_com_espacos_entre_aspas() {
    let raw: &[u8] = b"Content-Type: multipart/mixed;\r\n\tboundary=\"a b = c; d\"\r\n\r\n\
--a b = c; d  \r\nContent-Type: text/plain\r\n\r\num\r\n\
--a b = c; dX nao e delimitador\r\n\
--a b = c; d\r\n\r\ndois\r\n\
--a b = c; d--\r\n";
    assert_eq!(section(raw, "1").unwrap(), b"um\r\n--a b = c; dX nao e delimitador");
    assert_eq!(section(raw, "2").unwrap(), b"dois");
    let (acc, _srv) = caixa(&[raw]);
    let got = session(&acc).uid_fetch("1", "(BODYSTRUCTURE)").unwrap();
    let got = got.iter().next().unwrap();
    let (bodies, boundary) = children(got.bodystructure().unwrap()).unwrap();
    assert_eq!((bodies.len(), boundary), (2, "a b = c; d"));
}

#[test]
fn conjunto_de_uids_ignora_o_que_nao_existe() {
    let raw = mail(1, 0);
    let (acc, srv) = caixa(&[&raw, &raw, &raw]);
    srv.lock().unwrap().remove(2);
    let mut s = session(&acc);
    let mut ask = |set: &str| -> Vec<(u32, u32)> {
        s.uid_fetch(set, "(FLAGS)").unwrap().iter().map(|f| (f.message, f.uid.unwrap())).collect()
    };
    // (número de sequência, UID)
    assert_eq!(ask("1,2,3"), [(1, 1), (2, 3)]);
    assert_eq!(ask("1:10"), [(1, 1), (2, 3)]);
    assert_eq!(ask("1:*"), [(1, 1), (2, 3)]);
    assert_eq!(ask("3"), [(2, 3)]);
    assert!(ask("7").is_empty() && ask("2").is_empty());
    let (empty, _srv) = caixa(&[]);
    assert!(session(&empty).uid_fetch("1:*", "(FLAGS)").unwrap().is_empty());
}

#[test]
fn literal_com_bytes_nao_ascii_sai_exato() {
    let mut raw = b"Content-Type: application/pdf; name=\"relat\xc3\xb3rio.pdf\"\r\n\
Content-Disposition: attachment\r\nContent-Transfer-Encoding: binary\r\n\r\n"
        .to_vec();
    let body: Vec<u8> = (0..=255).chain("ç ã é €\r\n".bytes()).collect();
    raw.extend(&body);
    let (acc, srv) = caixa(&[&raw]);
    let mut s = session(&acc);
    let got = s.uid_fetch("1", "(BODYSTRUCTURE BODY.PEEK[HEADER] BODY.PEEK[1])").unwrap();
    let got = got.iter().next().unwrap();
    assert_eq!(got.section(&part_path(&[1], None)), Some(&body[..]));
    // O contador soma as seções da mesma consulta e não conta o literal de dentro da estrutura.
    assert_eq!(srv.lock().unwrap().literal_bytes_of(1), raw.len() as u64);
    // Nome com acento vai na estrutura como literal.
    let BodyStructure::Basic { common, .. } = got.bodystructure().unwrap() else { panic!("basic") };
    assert_eq!(common.ty.params.as_ref().unwrap()[0].1, "relatório.pdf");
}

#[test]
fn secao_inexistente_devolve_nil() {
    let (acc, srv) = caixa(&[&fixture("06")]);
    let mut s = session(&acc);
    let got = s.run_command_and_read_response("UID FETCH 1 (BODY.PEEK[9] BODY.PEEK[1.HEADER] BODY.PEEK[2.5.MIME])").unwrap();
    assert_eq!(got, b"* 1 FETCH (UID 1 BODY[9] NIL BODY[1.HEADER] NIL BODY[2.5.MIME] NIL)\r\n");
    let parsed = s.uid_fetch("1", "(BODY.PEEK[9])").unwrap();
    assert_eq!(parsed.iter().next().unwrap().section(&part_path(&[9], None)), None);
    assert_eq!(srv.lock().unwrap().literal_bytes(), 0);
}

#[test]
fn examine_e_select_contam_a_pasta_e_body_sem_peek_marca_como_lida() {
    let (acc, srv) = caixa(&[&mail(1, 0), &mail(2, 0)]);
    let mut s = session(&acc);
    for m in [s.examine("INBOX").unwrap(), s.select("INBOX").unwrap()] {
        assert_eq!((m.exists, m.uid_validity, m.uid_next), (2, Some(7), Some(3)));
    }
    assert!(s.uid_fetch("1", "(BODY.PEEK[1])").is_ok());
    assert!(!srv.lock().unwrap().msgs[0].seen);
    // Somente leitura: nem sem `.PEEK` marca.
    s.examine("INBOX").unwrap();
    assert!(s.uid_fetch("1", "(BODY[1])").is_ok());
    assert!(!srv.lock().unwrap().msgs[0].seen);
    s.select("INBOX").unwrap();
    let before = srv.lock().unwrap().modseq;
    assert!(s.uid_fetch("1", "(BODY[1])").is_ok());
    assert!(srv.lock().unwrap().msgs[0].seen && !srv.lock().unwrap().msgs[1].seen);
    // A marcação sobe o MODSEQ, para o `CHANGEDSINCE` enxergar.
    assert_eq!(srv.lock().unwrap().msgs[0].modseq, before + 1);
    // Item ou seção que o falso não conhece vira erro, para o teste não passar em branco.
    for unknown in ["(ENVELOPE)", "(BODY.PEEK[TXET])", "(BODY.PEEK[HEADER.FIELDS.NOT (TO)])", "(BODY.PEEK[MIME])"] {
        assert!(s.uid_fetch("1", unknown).is_err(), "{unknown}");
    }
}

#[test]
fn as_demais_consultas_do_app_tambem_funcionam_na_caixa_de_verdade() {
    let (acc, srv, _) = start("ENABLE IDLE CONDSTORE QRESYNC UIDPLUS");
    srv.lock().unwrap().real = true;
    for n in 1..=3 {
        srv.lock().unwrap().add_raw("INBOX", mail(n, 0));
    }
    let mut store = Store::open_in_memory().unwrap();
    let mut live = Live::open(&acc).unwrap();
    imap_sync::sync_on(&mut live, &acc, &mut store, "INBOX", None).unwrap();
    // Incremental: `CHANGEDSINCE n VANISHED`.
    {
        let mut s = srv.lock().unwrap();
        s.set_seen(1);
        s.remove(2);
        s.add_raw("INBOX", mail(4, 0));
    }
    let r = imap_sync::sync_on(&mut live, &acc, &mut store, "INBOX", None).unwrap();
    assert_eq!((r.mode, r.delta.inserted.len(), r.delta.changed.len(), r.delta.removed.len()), ("qresync", 1, 1, 1));
    live.logout();
    // Salvar anexo / .eml pede a mensagem inteira.
    let raw = Live::once(&acc, |l| imap_sync::fetch_raw_on(l, "INBOX", None, 1)).unwrap();
    assert_eq!(raw, Some(mail(1, 0)));
    // Mover sem MOVE: lê o Message-ID por `HEADER.FIELDS`, copia e apaga; repetir não duplica.
    let hub = Hub::new();
    for _ in 0..2 {
        mail_core::outbox::apply_op_via(&hub, &acc, "INBOX", &[1], mail_core::OpKind::Move, "Archive").unwrap();
    }
    assert_eq!((count_in(&srv, "INBOX"), count_in(&srv, "Archive")), (2, 1));
    let s = srv.lock().unwrap();
    assert!(s.log.iter().any(|c| c.contains("HEADER.FIELDS (MESSAGE-ID)")), "{:?}", s.log);
}

/// Caixa com `n` mensagens grandes (sem corpo depois da sync) em cada pasta, já no banco. Contadores zerados.
fn sem_corpo(folders: &[(&str, usize)]) -> (ImapAccount, Shared, Store, Vec<Vec<i64>>) {
    let (acc, srv) = caixa(&[]);
    {
        let mut s = srv.lock().unwrap();
        for (folder, n) in folders {
            for _ in 0..*n {
                let raw = mail(s.next_uid, 600);
                s.add_raw(folder, raw);
            }
        }
    }
    let mut store = Store::open_in_memory().unwrap();
    let ids: Vec<Vec<i64>> = folders
        .iter()
        .map(|(folder, _)| {
            let mut ids = imap_sync::sync_mailbox(&acc, &mut store, folder, None).unwrap().delta.inserted;
            ids.sort_unstable();
            ids
        })
        .collect();
    assert!(ids.iter().flatten().all(|id| !loaded(&store, *id)));
    srv.lock().unwrap().reset_counters();
    (acc, srv, store, ids)
}

fn loaded(store: &Store, id: i64) -> bool {
    store.get(id).unwrap().unwrap().body_loaded
}

/// (`SELECT`, `UID FETCH`) que o servidor recebeu desde o último `reset_counters`.
pub(super) fn asked(srv: &Shared) -> (usize, usize) {
    let s = srv.lock().unwrap();
    (s.count("SELECT"), s.count("UID FETCH"))
}

#[test]
fn aberturas_seguidas_na_mesma_pasta_fazem_um_select_so() {
    let (acc, srv, mut store, ids) = sem_corpo(&[("INBOX", 3)]);
    let hub = Hub::new();
    for &id in &ids[0] {
        assert!(imap_sync::load_body(&hub, &acc, &mut store, id).unwrap());
    }
    assert_eq!(asked(&srv), (1, 3));
}

#[test]
fn trocar_de_pasta_faz_um_select_a_cada_troca() {
    let (acc, srv, mut store, ids) = sem_corpo(&[("INBOX", 2), ("Sent", 2)]);
    let hub = Hub::new();
    for id in [ids[0][0], ids[1][0], ids[0][1], ids[1][1]] {
        assert!(imap_sync::load_body(&hub, &acc, &mut store, id).unwrap());
    }
    assert_eq!(asked(&srv), (4, 4));
}

#[test]
fn uid_que_nao_vem_refaz_o_select_uma_vez_so() {
    let (acc, srv, mut store, ids) = sem_corpo(&[("INBOX", 2)]);
    let hub = Hub::new();
    assert!(imap_sync::load_body(&hub, &acc, &mut store, ids[0][0]).unwrap());
    srv.lock().unwrap().remove(2);
    srv.lock().unwrap().reset_counters();
    assert!(!imap_sync::load_body(&hub, &acc, &mut store, ids[0][1]).unwrap());
    assert_eq!(asked(&srv), (1, 2), "um SELECT a mais e uma nova tentativa");
    assert!(!loaded(&store, ids[0][1]));
    // Pasta recém-selecionada: a ausência já é a resposta.
    srv.lock().unwrap().reset_counters();
    assert!(!imap_sync::load_body(&Hub::new(), &acc, &mut store, ids[0][1]).unwrap());
    assert_eq!(asked(&srv), (1, 1));
}

#[test]
fn sessao_derrubada_entre_duas_aberturas_reconecta_e_seleciona_de_novo() {
    let (acc, srv, mut store, ids) = sem_corpo(&[("INBOX", 2)]);
    let hub = Hub::new();
    assert!(imap_sync::load_body(&hub, &acc, &mut store, ids[0][0]).unwrap());
    srv.lock().unwrap().reset_counters();
    srv.lock().unwrap().drop_on = Some("UID FETCH".into());
    assert!(imap_sync::load_body(&hub, &acc, &mut store, ids[0][1]).unwrap());
    // O pedido que caiu e a repetição, já com a pasta selecionada na conexão nova.
    assert_eq!(asked(&srv), (1, 2));
}

#[test]
fn sync_manda_o_seu_select_e_o_corpo_seguinte_nao_repete() {
    let (acc, srv, mut store, ids) = sem_corpo(&[("INBOX", 3)]);
    let mut live = Live::open(&acc).unwrap();
    assert!(imap_sync::load_body_on(&mut live, &acc, &mut store, ids[0][0]).unwrap());
    imap_sync::sync_on(&mut live, &acc, &mut store, "INBOX", None).unwrap();
    assert_eq!(srv.lock().unwrap().count("SELECT"), 2);
    srv.lock().unwrap().reset_counters();
    assert!(imap_sync::load_body_on(&mut live, &acc, &mut store, ids[0][1]).unwrap());
    assert!(imap_sync::load_body_on(&mut live, &acc, &mut store, ids[0][2]).unwrap());
    assert_eq!(asked(&srv), (0, 2));
    live.logout();
}

#[test]
fn outra_operacao_na_sessao_atualiza_a_pasta_lembrada() {
    let (acc, srv, mut store, ids) = sem_corpo(&[("INBOX", 2), ("Sent", 1)]);
    let mut live = Live::open(&acc).unwrap();
    assert!(imap_sync::load_body_on(&mut live, &acc, &mut store, ids[0][0]).unwrap());
    imap_sync::set_flag_on(&mut live, "Sent", &[3], imap_sync::MsgFlag::Seen, true).unwrap();
    srv.lock().unwrap().reset_counters();
    assert!(imap_sync::load_body_on(&mut live, &acc, &mut store, ids[0][1]).unwrap());
    assert_eq!(asked(&srv), (1, 1));
    live.logout();
}

#[test]
fn corpos_do_fio_vem_numa_consulta_por_pasta() {
    let (acc, srv, mut store, ids) = sem_corpo(&[("INBOX", 5)]);
    let done = imap_sync::load_bodies(&Hub::new(), &acc, &mut store, &ids[0]).unwrap();
    assert_eq!(done, ids[0]);
    assert_eq!(asked(&srv), (1, 1));
    assert!(ids[0].iter().all(|id| loaded(&store, *id)));
    // Nada foi marcado como lido.
    assert!(ids[0].iter().all(|id| !store.get(*id).unwrap().unwrap().summary.seen));
    assert!(srv.lock().unwrap().msgs.iter().all(|m| !m.seen));
}

#[test]
fn fio_grande_vai_em_lotes_de_dez() {
    let (acc, srv, mut store, ids) = sem_corpo(&[("INBOX", 12)]);
    assert_eq!(imap_sync::load_bodies(&Hub::new(), &acc, &mut store, &ids[0]).unwrap().len(), 12);
    assert_eq!(asked(&srv), (1, 2));
}

#[test]
fn fio_em_duas_pastas_faz_um_select_em_cada() {
    let (acc, srv, mut store, ids) = sem_corpo(&[("INBOX", 3), ("Sent", 2)]);
    // Intercalados e com repetidos.
    let all = [ids[0][0], ids[1][0], ids[0][1], ids[1][1], ids[0][2], ids[0][0]];
    assert_eq!(imap_sync::load_bodies(&Hub::new(), &acc, &mut store, &all).unwrap().len(), 5);
    assert_eq!(asked(&srv), (2, 2));
}

#[test]
fn nada_a_baixar_nao_toca_no_servidor() {
    let (acc, srv, mut store, ids) = sem_corpo(&[("INBOX", 2)]);
    imap_sync::load_bodies(&Hub::new(), &acc, &mut store, &ids[0]).unwrap();
    srv.lock().unwrap().reset_counters();
    let hub = Hub::new();
    for list in [ids[0].as_slice(), &[], &[9999]] {
        assert!(imap_sync::load_bodies(&hub, &acc, &mut store, list).unwrap().is_empty());
    }
    assert!(srv.lock().unwrap().log.is_empty(), "{:?}", srv.lock().unwrap().log);
}

#[test]
fn apagada_no_servidor_no_meio_do_lote_nao_impede_as_outras() {
    let (acc, srv, mut store, ids) = sem_corpo(&[("INBOX", 5)]);
    srv.lock().unwrap().remove(3);
    let mut all = ids[0].clone();
    all.push(9999);
    let done = imap_sync::load_bodies(&Hub::new(), &acc, &mut store, &all).unwrap();
    assert_eq!(done, [ids[0][0], ids[0][1], ids[0][3], ids[0][4]]);
    assert!(!loaded(&store, ids[0][2]));
    // Pasta recém-selecionada: não repete.
    assert_eq!(asked(&srv), (1, 1));
}

#[test]
fn erro_no_meio_dos_lotes_guarda_o_que_ja_veio() {
    let (acc, srv, mut store, ids) = sem_corpo(&[("INBOX", 12), ("Sent", 1)]);
    let all: Vec<i64> = ids.concat();
    // Cai no `SELECT` da segunda pasta: o Hub reconecta e pede só o que faltou.
    srv.lock().unwrap().drop_on = Some("SELECT \"SENT\"".into());
    assert_eq!(imap_sync::load_bodies(&Hub::new(), &acc, &mut store, &all).unwrap().len(), 13);
    assert_eq!(asked(&srv), (3, 3));

    // Sem volta: o erro sobe para quem chamou e o que veio da primeira pasta continua gravado.
    let (acc, srv, mut store, ids) = sem_corpo(&[("INBOX", 2), ("Sent", 1)]);
    srv.lock().unwrap().drop_always = Some("SELECT \"SENT\"".into());
    let e = imap_sync::load_bodies(&Hub::new(), &acc, &mut store, &ids.concat()).unwrap_err();
    assert!(e.is_network(), "{e}");
    assert!(ids[0].iter().all(|id| loaded(&store, *id)) && !loaded(&store, ids[1][0]));
}
