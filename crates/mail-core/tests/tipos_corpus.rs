//! Corpus dos tipos de e-mail (`fixtures/tipos/*.eml`) pelo caminho real (`parse` → `Store` → `get`).
//! O resumo de cada item é comparado com `fixtures/tipos/resumo.txt`, para qualquer mudança de comportamento
//! aparecer no diff. Para regravar depois de uma mudança intencional: `ATUALIZAR_RESUMO=1 cargo test -p mail-core
//! --test tipos_corpus`.

use std::fmt::Write as _;
use std::path::PathBuf;

use mail_core::{attachments, imap_sync, MessageDetail, Store};

fn dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/tipos")
}

/// (nome sem `.eml`, bytes, mensagem como o app a recebe), em ordem de nome.
fn corpus() -> Vec<(String, Vec<u8>, MessageDetail)> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir()).unwrap().map(|e| e.unwrap().path()).collect();
    files.retain(|p| p.extension().is_some_and(|e| e == "eml"));
    files.sort();
    let mut store = Store::open_in_memory().unwrap();
    (1u32..)
        .zip(files)
        .map(|(uid, path)| {
            let raw = std::fs::read(&path).unwrap();
            let message = imap_sync::parse(uid, &raw, false, false, 0, "renan@exemplo.com");
            let id = store.insert_messages("a", "INBOX", &[message]).unwrap()[0];
            let name = path.file_stem().unwrap().to_str().unwrap().to_string();
            (name, raw, store.get(id).unwrap().unwrap())
        })
        .collect()
}

fn summary(name: &str, d: &MessageDetail) -> String {
    let mut out = format!("== {name}\n");
    let chars = |s: &str| s.chars().count();
    writeln!(out, "body_text: {} caracteres", chars(&d.body_text)).unwrap();
    writeln!(out, "body_html: {} caracteres, {} <img src=\"data:", chars(&d.body_html), d.body_html.matches("<img src=\"data:").count()).unwrap();
    writeln!(out, "data: no HTML: {}", d.body_html.matches("data:image/").count()).unwrap();
    writeln!(out, "texto: {:?}", d.body_text.chars().take(80).collect::<String>()).unwrap();
    writeln!(out, "snippet: {:?}", d.summary.snippet).unwrap();
    writeln!(out, "fresh: {}", d.fresh.as_deref().map_or("-".into(), |f| format!("{} caracteres", chars(f)))).unwrap();
    writeln!(out, "anexos: {}", d.attachments.len()).unwrap();
    for a in &d.attachments {
        let part = a.part.map_or("-".into(), |p| p.to_string());
        writeln!(out, "  index={} part={part} nome={:?} mime={} tamanho={}", a.index, a.name, a.mime, a.size).unwrap();
    }
    writeln!(out, "extras: {}", serde_json::to_string(&d.extras).unwrap()).unwrap();
    out
}

#[test]
fn resumo_do_corpus_nao_muda_sem_querer() {
    let got = corpus().iter().map(|(n, _, d)| summary(n, d)).collect::<Vec<_>>().join("\n");
    let path = dir().join("resumo.txt");
    if std::env::var_os("ATUALIZAR_RESUMO").is_some() {
        std::fs::write(&path, &got).unwrap();
        return;
    }
    let want = std::fs::read_to_string(&path).unwrap().replace("\r\n", "\n");
    let got_lines: Vec<&str> = got.lines().collect();
    let want_lines: Vec<&str> = want.lines().collect();
    for i in 0..got_lines.len().max(want_lines.len()) {
        assert_eq!(got_lines.get(i), want_lines.get(i), "resumo.txt difere na linha {} (ATUALIZAR_RESUMO=1 regrava)", i + 1);
    }
}

fn get<'a>(all: &'a [(String, Vec<u8>, MessageDetail)], prefix: &str) -> &'a MessageDetail {
    &all.iter().find(|(n, _, _)| n.starts_with(prefix)).unwrap().2
}

/// Cada trecho aparece, depois do anterior.
fn in_order(haystack: &str, needles: &[&str]) {
    let mut at = 0;
    for n in needles {
        let pos = haystack[at..].find(n).unwrap_or_else(|| panic!("{n:?} não está, nesta ordem, em {:?}", haystack.chars().take(400).collect::<String>()));
        at += pos + n.len();
    }
}

#[test]
fn conteudo_que_sumia_aparece_na_ordem() {
    let all = corpus();
    let html = get(&all, "07");
    in_order(&html.body_html, &["mancha no canto", "<img src=\"data:image/jpeg", "infiltração"]);
    assert!(html.attachments.is_empty());

    let text = get(&all, "08");
    in_order(&text.body_text, &["mancha no canto", "infiltração", "Enviado do meu iPhone"]);
    in_order(&text.body_html, &["mancha no canto", "<img src=\"data:image/jpeg", "infiltração"]);
    assert!(text.attachments.is_empty());

    assert!(get(&all, "09").body_html.starts_with("<img src=\"data:image/png"));

    for n in ["05", "22"] {
        let m = get(&all, n);
        assert!(m.body_html.contains("data:image/") && !m.body_html.contains("cid:"), "{n}");
        assert!(m.attachments.is_empty(), "{n}: {:?}", m.attachments);
    }
    for n in ["14", "15", "16"] {
        assert!(get(&all, n).attachments.is_empty(), "{n}");
    }
}

#[test]
fn convite_vira_cartao_sem_anexo_sem_nome() {
    let all = corpus();
    for (prefix, file) in [("10", "invite.ics"), ("11", "convite.ics")] {
        let (_, raw, d) = all.iter().find(|(n, _, _)| n.starts_with(prefix)).unwrap();
        let invite = d.extras.invite.as_ref().expect("convite");
        assert_eq!(invite.summary, "Alinhamento do projeto de janeiro");
        assert_eq!((invite.start.as_str(), invite.end.as_deref()), ("2027-01-12T13:00:00", Some("2027-01-12T14:00:00")));
        assert_eq!((invite.tzid.as_deref(), invite.all_day, invite.method.as_str()), (Some("UTC"), false, "REQUEST"));
        assert_eq!(invite.location, "Sala 2 - Rua das Flores, 100");
        assert_eq!((invite.organizer_name.as_str(), invite.organizer_addr.as_str(), invite.attendees), ("Camila Prado", "camila@exemplo.com", 1));
        assert_eq!(d.attachments.iter().map(|a| a.name.as_str()).collect::<Vec<_>>(), [file]);
        assert_eq!(invite.attachment, Some(d.attachments[0].index));
        let (_, data) = attachments::extract(raw, invite.attachment.unwrap()).unwrap();
        assert!(data.starts_with(b"BEGIN:VCALENDAR"), "{prefix}");
    }
}

#[test]
fn mensagem_interna_vem_legivel_e_o_eml_continua_na_lista() {
    let all = corpus();
    for (prefix, file) in [("12", "original.eml"), ("13", "Cotacao 2231.eml")] {
        let d = get(&all, prefix);
        assert_eq!(d.extras.inner.len(), 1);
        let inner = &d.extras.inner[0];
        assert_eq!((inner.from_name.as_str(), inner.from_addr.as_str()), ("Fornecedor Exemplo", "vendas@exemplo.com.br"));
        assert_eq!((inner.subject.as_str(), inner.date), ("Cotacao 2231", 1_797_944_400));
        in_order(&inner.body_html, &["Cotação 2231", "4.380,00", "10 dias"]);
        in_order(&inner.body_text, &["Cotação 2231", "4.380,00", "10 dias"]);
        assert_eq!(d.attachments.iter().map(|a| a.name.as_str()).collect::<Vec<_>>(), [file]);
        assert_eq!(inner.attachment, Some(d.attachments[0].index));
    }
    assert!(get(&all, "13").summary.snippet.starts_with("Cotação 2231"));
    assert_eq!(get(&all, "12").summary.snippet, "Renan, segue em anexo.");
}

#[test]
fn winmail_vira_aviso_e_continua_extraivel() {
    let all = corpus();
    let (_, raw, d) = all.iter().find(|(n, _, _)| n.starts_with("23")).unwrap();
    assert_eq!(d.extras.notice.as_deref(), Some("tnef"));
    assert_eq!(d.attachments[0].name, "winmail.dat");
    assert_eq!(attachments::extract(raw, d.attachments[0].index).unwrap().1.len() as u64, d.attachments[0].size);
}

#[test]
fn extras_voltam_iguais_do_banco() {
    let mut store = Store::open_in_memory().unwrap();
    for (uid, (name, raw, _)) in (1u32..).zip(corpus()) {
        let parsed = imap_sync::parse(uid, &raw, false, false, 0, "renan@exemplo.com");
        let id = store.insert_messages("a", "INBOX", std::slice::from_ref(&parsed)).unwrap()[0];
        assert_eq!(store.get(id).unwrap().unwrap().extras, parsed.extras, "insert: {name}");
        let mut header = parsed.clone();
        (header.uid, header.header_only, header.extras) = (uid + 100, true, Default::default());
        let id = store.insert_messages("a", "INBOX", &[header]).unwrap()[0];
        store.set_body("a", "INBOX", uid + 100, &parsed).unwrap();
        assert_eq!(store.get(id).unwrap().unwrap().extras, parsed.extras, "set_body: {name}");
    }
}

#[test]
fn texto_flowed_e_reunido_e_o_alinhado_por_espacos_nao_muda() {
    let all = corpus();
    let flowed = &get(&all, "01").body_text;
    let lines: Vec<&str> = flowed.lines().collect();
    assert!(lines.iter().any(|l| l.starts_with("Passando para confirmar") && l.ends_with("antes de aprovar a compra.")), "{flowed}");
    assert!(lines.iter().any(|l| l.starts_with("> Consigo") && l.ends_with("montar o material.")), "{flowed}");
    assert!(lines.iter().any(|l| l.starts_with(">> Podemos") && l.ends_with("sistema de reservas.")), "{flowed}");
    in_order(flowed, &["Camila\r\n\r\n-- \r\nCamila Prado\r\nCoordenação"]);

    let (_, raw, fixed) = all.iter().find(|(n, _, _)| n.starts_with("02")).unwrap();
    let original = mail_parser::MessageParser::default().parse(raw).unwrap().body_text(0).unwrap().into_owned();
    assert_eq!(fixed.body_text, original);
}

#[test]
fn todo_anexo_listado_no_corpus_e_extraivel_e_vai_no_encaminhamento() {
    for (name, raw, d) in corpus() {
        let msg = mail_parser::MessageParser::default().parse(&raw).unwrap();
        for a in &d.attachments {
            let (got, data) = attachments::extract(&raw, a.index).unwrap_or_else(|| panic!("{name}: {a:?}"));
            assert_eq!(&got, a, "{name}");
            let id = a.part.unwrap_or_else(|| msg.attachments().nth(a.index as usize).unwrap().id());
            assert_eq!(data, msg.part(id).unwrap().decoded().into_owned(), "{name}");
        }
        let out = attachments::to_outgoing(&raw, &d.attachments);
        assert_eq!(out.iter().map(|o| &o.name).collect::<Vec<_>>(), d.attachments.iter().map(|a| &a.name).collect::<Vec<_>>(), "{name}");
    }
}
