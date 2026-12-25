//! Corpo leve (`skeleton`): o que ele grava é igual ao da mensagem inteira, sem baixar os anexos; e qualquer resposta
//! fora do esperado termina na mensagem inteira.

use super::caixa_real::{asked, caixa, fixtures};
use super::mailbox::Fault;
use super::*;
use base64::Engine;
use mail_core::attachments::{extract, Attachment};
use mail_core::store::NewMessage;
use proptest::prelude::*;

const ME: &str = "eu@exemplo.com";
const WHOLE: &str = "(UID BODY.PEEK[])";

fn b64(data: &[u8]) -> String {
    let text = base64::engine::general_purpose::STANDARD.encode(data);
    text.as_bytes().chunks(76).map(|c| std::str::from_utf8(c).unwrap()).collect::<Vec<_>>().join("\r\n")
}

/// Bytes que mudam de um arquivo para outro, para a troca de um pelo outro aparecer.
fn bytes(seed: u8, len: usize) -> Vec<u8> {
    (0..len).map(|i| (i as u32).wrapping_mul(31).wrapping_add(u32::from(seed) * 7) as u8).collect()
}

fn file(headers: &str, data: &[u8]) -> String {
    format!("{headers}\r\nContent-Transfer-Encoding: base64\r\n\r\n{}", b64(data))
}

fn pdf(name: &str, len: usize) -> String {
    file(&format!("Content-Type: application/pdf\r\nContent-Disposition: attachment; filename=\"{name}\""), &bytes(name.len() as u8, len))
}

fn text(body: &str) -> String {
    format!("Content-Type: text/plain; charset=utf-8\r\n\r\n{body}")
}

fn html(body: &str) -> String {
    format!("Content-Type: text/html; charset=utf-8\r\n\r\n{body}")
}

fn multi(kind: &str, boundary: &str, parts: &[String]) -> String {
    let body: String = parts.iter().map(|p| format!("--{boundary}\r\n{p}\r\n")).collect();
    format!("Content-Type: multipart/{kind}; boundary=\"{boundary}\"\r\n\r\n{body}--{boundary}--\r\n")
}

fn message(entity: &str) -> Vec<u8> {
    format!("From: Ana <ana@exemplo.com>\r\nTo: {ME}\r\nSubject: Teste\r\nMIME-Version: 1.0\r\n{entity}").into_bytes()
}

fn whole(raw: &[u8]) -> NewMessage {
    imap_sync::parse(1, raw, false, false, 0, ME)
}

fn same_list(name: &str, light: &[Attachment], whole: &[Attachment]) {
    let key = |l: &[Attachment]| l.iter().map(|a| (a.name.clone(), a.mime.clone(), a.index, a.part)).collect::<Vec<_>>();
    assert_eq!(key(light), key(whole), "{name}: anexos");
    for (l, w) in light.iter().zip(whole) {
        assert!(l.size.abs_diff(w.size) * 100 <= w.size, "{name}: {} com {} bytes, eram {}", l.name, l.size, w.size);
    }
}

fn same(name: &str, light: &NewMessage, whole: &NewMessage) {
    assert_eq!(light.body_text, whole.body_text, "{name}: texto");
    assert!(light.body_html == whole.body_html, "{name}: HTML de {} e {} bytes", light.body_html.len(), whole.body_html.len());
    assert_eq!(light.extras, whole.extras, "{name}: extras");
    assert_eq!(light.subject, whole.subject, "{name}: assunto");
    assert_eq!(light.unsub, whole.unsub, "{name}: cancelamento");
    same_list(name, &light.attachments, &whole.attachments);
}

/// Todo anexo listado pelo caminho leve sai da mensagem inteira com o mesmo nome e os mesmos bytes.
fn same_files(name: &str, raw: &[u8], light: &[Attachment], whole: &[Attachment]) {
    for (l, w) in light.iter().zip(whole) {
        let (got, data) = extract(raw, l.index).unwrap_or_else(|| panic!("{name}: {l:?} não existe"));
        assert_eq!((&got.name, &got.mime, got.part), (&l.name, &l.mime, l.part), "{name}");
        assert_eq!(Some(data), extract(raw, w.index).map(|x| x.1), "{name}: {}", l.name);
    }
}

/// Caixa sincronizada, com os corpos por baixar. Ids na ordem dos UIDs, contadores zerados.
fn synced(raws: &[&[u8]]) -> (ImapAccount, Shared, Store, Vec<i64>) {
    let (acc, srv) = caixa(raws);
    let mut store = Store::open_in_memory().unwrap();
    let mut ids = imap_sync::sync_mailbox(&acc, &mut store, "INBOX", None).unwrap().delta.inserted;
    ids.sort_by_key(|id| store.get(*id).unwrap().unwrap().summary.uid);
    assert!(ids.iter().all(|id| !store.get(*id).unwrap().unwrap().body_loaded));
    srv.lock().unwrap().reset_counters();
    (acc, srv, store, ids)
}

/// O gravado no banco é igual ao que a mensagem inteira daria (inclusive a prévia).
fn stored_same(name: &str, store: &Store, id: i64, raw: &[u8]) {
    let got = store.get(id).unwrap().unwrap();
    assert!(got.body_loaded, "{name}: sem corpo");
    let mut other = Store::open_in_memory().unwrap();
    let ids = other.insert_messages("a", "INBOX", &[whole(raw)]).unwrap();
    let want = other.get(ids[0]).unwrap().unwrap();
    assert_eq!(got.summary.snippet, want.summary.snippet, "{name}: prévia");
    assert_eq!(got.body_text, want.body_text, "{name}: texto");
    assert!(got.body_html == want.body_html, "{name}: HTML");
    assert_eq!(got.extras, want.extras, "{name}: extras");
    same_list(name, &got.attachments, &want.attachments);
    same_files(name, raw, &got.attachments, &want.attachments);
}

fn asked_whole(srv: &Shared) -> usize {
    cmds(srv).iter().filter(|c| c.ends_with(WHOLE)).count()
}

/// Abre pelo caminho do app e confere com a inteira. Devolve (bytes baixados, pedidos de mensagem inteira).
fn open(name: &str, raw: &[u8]) -> (u64, usize) {
    let (acc, srv, mut store, ids) = synced(&[raw]);
    assert!(imap_sync::load_body(&Hub::new(), &acc, &mut store, ids[0]).unwrap(), "{name}");
    stored_same(name, &store, ids[0], raw);
    let bytes = srv.lock().unwrap().literal_bytes_of(1);
    (bytes, asked_whole(&srv))
}

/// Abre e exige que nada tenha vindo inteiro. Devolve os bytes baixados.
fn open_light(name: &str, raw: &[u8]) -> u64 {
    let (bytes, whole) = open(name, raw);
    assert_eq!(whole, 0, "{name}: veio inteira");
    assert!(bytes < raw.len() as u64, "{name}: {bytes} de {}", raw.len());
    bytes
}

const MB: usize = 1024 * 1024;

/// Cabeçalho longo: passa do limite de mensagem pequena sem mudar a árvore MIME.
fn padded(raw: &[u8]) -> Vec<u8> {
    let pad = format!("X-Enchimento: x{}\r\n", "\r\n xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx".repeat(4000));
    assert!(pad.len() > 256 * 1024);
    [pad.as_bytes(), raw].concat()
}

#[test]
fn fixtures_engordadas_saem_iguais_as_inteiras() {
    let all: Vec<(String, Vec<u8>)> = fixtures().into_iter().map(|(n, r)| (n, padded(&r))).collect();
    let (acc, srv, mut store, ids) = synced(&all.iter().map(|(_, r)| r.as_slice()).collect::<Vec<_>>());
    // Esqueleto forçado: a economia destas é pequena e, no app, quase todas viriam inteiras.
    let mut live = Live::open(&acc).unwrap();
    let mut single = Vec::new();
    println!("fixture engordada | inteira | leve (forçado)");
    for (uid, (name, raw)) in (1u32..).zip(&all) {
        srv.lock().unwrap().reset_counters();
        match imap_sync::light_body_on(&mut live, &acc, "INBOX", uid).unwrap() {
            Some(light) => {
                let whole = whole(raw);
                same(name, &light, &whole);
                same_files(name, raw, &light.attachments, &whole.attachments);
                println!("{name} | {} | {}", raw.len(), srv.lock().unwrap().literal_bytes_of(uid));
            }
            None => {
                println!("{name} | {} | inteira (uma parte só)", raw.len());
                single.push(name[..2].to_string());
            }
        }
    }
    live.logout();
    // Sem multipart, o corpo é a mensagem: não há o que pular.
    for (name, raw) in &all {
        let multipart = String::from_utf8_lossy(raw).to_lowercase().contains("\r\ncontent-type: multipart/");
        assert_eq!(single.contains(&name[..2].to_string()), !multipart, "{name}");
    }
    // Pelo caminho do app.
    assert_eq!(imap_sync::load_bodies(&Hub::new(), &acc, &mut store, &ids).unwrap().len(), 23);
    for (id, (name, raw)) in ids.iter().zip(&all) {
        stored_same(name, &store, *id, raw);
    }
}

/// Cada fixture como a primeira parte de uma mensagem com um PDF de 1 MB: aqui o caminho do app tem o que economizar.
#[test]
fn fixtures_com_um_anexo_de_1_mb_nao_baixam_o_anexo() {
    println!("fixture + PDF de 1 MB | inteira | leve");
    for (name, raw) in fixtures() {
        let raw = String::from_utf8(raw).unwrap();
        // Os campos `Content-*` do topo descem para a parte; o resto continua sendo da mensagem.
        let (head, body) = raw.split_once("\r\n\r\n").unwrap();
        let (mut top, mut part) = (String::new(), String::new());
        let mut content = false;
        for line in head.split("\r\n") {
            if !line.starts_with([' ', '\t']) {
                content = line.to_ascii_lowercase().starts_with("content-");
            }
            let to = if content { &mut part } else { &mut top };
            to.push_str(line);
            to.push_str("\r\n");
        }
        let raw = format!("{top}{}", multi("mixed", "=_fora", &[format!("{part}\r\n{body}"), pdf("proposta.pdf", MB)])).into_bytes();
        let got = open_light(&name, &raw);
        assert!(got + MB as u64 <= raw.len() as u64, "{name}: {got} de {}", raw.len());
        println!("{name} | {} | {got}", raw.len());
    }
}

#[test]
fn texto_puro_grande_vem_inteiro() {
    let raw = message(&text(&"linha comprida de um relatório automático\r\n".repeat(12_000)));
    let (bytes, whole) = open("texto", &raw);
    assert_eq!((bytes, whole), (raw.len() as u64, 1));
}

#[test]
fn arvore_de_tres_niveis_com_anexo() {
    let png = file("Content-Type: image/png; name=\"logo.png\"\r\nContent-ID: <logo@x>\r\nContent-Disposition: inline", &bytes(1, 60_000));
    let alternative = multi("alternative", "c", &[text("olá"), html("<p>olá</p><img src=\"cid:logo@x\">")]);
    let raw = message(&multi("mixed", "a", &[multi("related", "b", &[alternative, png]), pdf("contrato.pdf", 2 * MB)]));
    assert!(whole(&raw).body_html.contains("data:image/png"));
    let got = open_light("três níveis", &raw);
    assert!(got < 100_000, "{got}");
}

#[test]
fn imagem_cid_de_3_mb_vira_anexo_sem_ser_baixada() {
    let png = file("Content-Type: image/png; name=\"foto.png\"\r\nContent-ID: <foto@x>\r\nContent-Disposition: inline", &bytes(1, 3 * MB));
    let raw = message(&multi("related", "a", &[html("<img src=\"cid:foto@x\">"), png]));
    let w = whole(&raw);
    assert!(!w.body_html.contains("data:") && w.attachments.len() == 1);
    assert!(open_light("cid de 3 MB", &raw) < 10_000);
}

#[test]
fn doze_imagens_de_1_mb_embutem_as_mesmas_ate_o_teto() {
    let mut parts = vec![html(&(0..12).map(|i| format!("<img src=\"cid:f{i}@x\">")).collect::<String>())];
    parts.extend((0..12).map(|i| {
        let head = format!("Content-Type: image/jpeg; name=\"f{i}.jpg\"\r\nContent-ID: <f{i}@x>\r\nContent-Disposition: inline");
        file(&head, &bytes(i, MB))
    }));
    let raw = message(&multi("related", "a", &parts));
    let w = whole(&raw);
    assert_eq!((w.body_html.matches("data:image/jpeg").count(), w.attachments.len()), (8, 4));
    let got = open_light("doze imagens", &raw);
    assert!(got < 10 * MB as u64 * 78 / 57, "{got}");
}

#[test]
fn imagens_que_o_html_nao_chama_nao_tiram_o_lugar_da_que_ele_chama() {
    // Mídia de `mixed` que não é do corpo ocupa o orçamento do plano, mas não o do leitor: a chamada vem depois.
    let photo = |i: u8, disposition: &str| {
        let head = format!("Content-Type: image/jpeg; name=\"f{i}.jpg\"\r\nContent-ID: <f{i}@x>\r\nContent-Disposition: {disposition}");
        file(&head, &bytes(i, MB + MB / 2))
    };
    let mut parts = vec![html("<img src=\"cid:f9@x\">")];
    parts.extend((0..6).map(|i| photo(i, "inline")));
    parts.push(photo(9, "inline"));
    let raw = message(&multi("related", "a", &parts));
    open_light("chamada por último", &raw);
    // Anexada, mas chamada pelo HTML: também aparece.
    let raw = message(&multi("related", "a", &[html("<img src=\"cid:f9@x\">"), photo(9, "attachment"), pdf("x.pdf", MB)]));
    assert!(whole(&raw).body_html.contains("data:image/jpeg"));
    open_light("anexada e chamada", &raw);
}

fn inner(extra: Option<String>) -> String {
    let body = text("Texto da interna.");
    let entity = match extra {
        Some(e) => multi("mixed", "i", &[body, e]),
        None => body,
    };
    format!("Content-Type: message/rfc822\r\nContent-Disposition: attachment\r\n\r\nFrom: Bia <bia@exemplo.com>\r\nSubject: Cotação 2231\r\n{entity}")
}

#[test]
fn interna_pequena_vem_inteira() {
    let raw = message(&multi("mixed", "a", &[text("Veja abaixo."), inner(Some(pdf("i.pdf", 3000))), pdf("fora.pdf", MB)]));
    assert_eq!(whole(&raw).extras.inner.len(), 1);
    assert!(open_light("interna pequena", &raw) < 20_000);
}

#[test]
fn interna_de_5_mb_fica_so_como_anexo() {
    let raw = message(&multi("mixed", "a", &[text("Veja abaixo."), inner(Some(pdf("i.pdf", 5 * MB))), pdf("fora.pdf", MB)]));
    let (acc, srv, mut store, ids) = synced(&[&raw]);
    assert!(imap_sync::load_body(&Hub::new(), &acc, &mut store, ids[0]).unwrap());
    let (got, want) = (store.get(ids[0]).unwrap().unwrap(), whole(&raw));
    assert_eq!(got.body_text, want.body_text);
    assert_eq!(got.attachments[0].name, "Cotação 2231.eml");
    same_list("interna de 5 MB", &got.attachments, &want.attachments);
    same_files("interna de 5 MB", &raw, &got.attachments, &want.attachments);
    // A única diferença para a inteira: ela não abre no leitor.
    assert_eq!((got.extras.inner.len(), want.extras.inner.len()), (0, 1));
    assert_eq!(asked_whole(&srv), 0);
    assert!(srv.lock().unwrap().literal_bytes() < 10_000);
}

#[test]
fn interna_grande_vem_inteira_quando_pular_mudaria_o_resto() {
    // Sem texto próprio, o leitor ficaria em branco.
    let big = || inner(Some(pdf("i.pdf", 2 * MB)));
    assert_eq!(open("só a interna", &message(&multi("mixed", "a", &[big()]))).1, 1);
    // Foto HEIC depois dela: `part` conta as partes de dentro da interna.
    let heic = file("Content-Type: image/heic; name=\"f.heic\"\r\nContent-Disposition: inline", &bytes(3, 9000));
    let raw = message(&multi("mixed", "a", &[text("oi"), big(), heic]));
    assert!(whole(&raw).attachments.iter().any(|a| a.part.is_some()));
    assert_eq!(open("mídia depois", &raw).1, 1);
}

#[test]
fn calendario_com_e_sem_nome() {
    let ics = "BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nUID:1@x\r\nSUMMARY:Reunião\r\nDTSTART:20261110T130000Z\r\nDTEND:20261110T140000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
    // Convite com mais de 4 KB, para não entrar pela regra da parte pequena.
    let ics = ics.replace("SUMMARY", &format!("DESCRIPTION:{}\r\nSUMMARY", "x".repeat(5000)));
    let named = file("Content-Type: text/calendar; charset=utf-8; name=\"convite.ics\"\r\nContent-Disposition: attachment; filename=\"convite.ics\"", ics.as_bytes());
    let unnamed = format!("Content-Type: text/calendar; charset=utf-8; method=REQUEST\r\n\r\n{ics}");
    for (name, parts) in [("com nome", vec![named.clone()]), ("sem nome", vec![unnamed.clone()]), ("os dois", vec![unnamed, named])] {
        let raw = message(&multi("mixed", "a", &[vec![text("oi")], parts, vec![pdf("x.pdf", MB)]].concat()));
        assert!(whole(&raw).extras.invite.is_some(), "{name}");
        open_light(name, &raw);
    }
}

#[test]
fn texto_anexado_nao_e_baixado_e_winmail_avisa() {
    let log = format!("Content-Type: text/plain; charset=utf-8\r\nContent-Disposition: attachment; filename=\"registro.txt\"\r\n\r\n{}", "linha do registro\r\n".repeat(60_000));
    let raw = message(&multi("mixed", "a", &[text("segue o registro"), log]));
    assert!(open_light("texto anexado", &raw) < 10_000);
    let tnef = file("Content-Type: application/ms-tnef; name=\"winmail.dat\"\r\nContent-Disposition: attachment; filename=\"winmail.dat\"", &bytes(2, MB));
    let raw = message(&multi("mixed", "a", &[text("oi"), tnef]));
    assert_eq!(whole(&raw).extras.notice.as_deref(), Some("tnef"));
    assert!(open_light("winmail.dat", &raw) < 10_000);
}

#[test]
fn boundary_estranho_preambulo_epilogo_e_nomes_codificados() {
    let names = ["filename*=UTF-8''relat%C3%B3rio.pdf", "filename=\"=?utf-8?B?cmVsYXTDs3Jpby5wZGY=?=\"", "filename*0=\"rela\"; filename*1=\"torio.pdf\""];
    for (boundary, name) in ["=_a b(c)'+,-./:=?", "----=_NextPart_000_0001_01DB.EXEMPLO", "x"].iter().zip(names) {
        let att = file(&format!("Content-Type: application/pdf\r\nContent-Disposition: attachment; {name}"), &bytes(1, MB));
        let entity = multi("mixed", boundary, &[text("corpo"), att]);
        let entity = entity.replacen("\r\n\r\n", "\r\n\r\nEsta mensagem usa MIME.\r\n", 1) + "epílogo que ninguém mostra\r\n";
        assert!(open_light(boundary, &message(&entity)) < 10_000);
    }
}

#[test]
fn cada_codificacao_de_texto_e_de_anexo() {
    let qp = "Content-Type: text/html; charset=iso-8859-1\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n<p>cota=E7=E3o =\r\nnova</p>".to_string();
    let base64 = file("Content-Type: text/plain; charset=utf-8", "ação em base64\r\n".as_bytes());
    let bit8 = "Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\nação em 8bit".to_string();
    let att8 = format!("Content-Type: text/csv\r\nContent-Disposition: attachment; filename=\"a.csv\"\r\nContent-Transfer-Encoding: 8bit\r\n\r\n{}", "é;1\r\n".repeat(100_000));
    let raw = message(&multi("mixed", "a", &[qp, base64, bit8, att8, pdf("b.pdf", MB)]));
    assert!(open_light("codificações", &raw) < 10_000);
}

/// O servidor lê o primeiro `Content-Disposition` e o parser o último: o texto que se julgava anexo é do corpo.
#[test]
fn parte_pulada_que_o_corpo_usa_e_baixada_depois() {
    let odd = format!(
        "Content-Type: text/plain; charset=utf-8\r\nContent-Disposition: attachment\r\nContent-Disposition: inline\r\n\r\n{}",
        "linha do corpo\r\n".repeat(6000)
    );
    let raw = message(&multi("mixed", "a", &[text("oi"), odd, pdf("x.pdf", MB)]));
    assert!(whole(&raw).body_text.contains("linha do corpo"));
    let (acc, srv, mut store, ids) = synced(&[&raw]);
    assert!(imap_sync::load_body(&Hub::new(), &acc, &mut store, ids[0]).unwrap());
    stored_same("disposição dupla", &store, ids[0], &raw);
    // Estrutura, seções e só a parte que faltou.
    assert_eq!((asked(&srv).1, asked_whole(&srv)), (3, 0), "{:?}", cmds(&srv));
}

fn with_big_file() -> Vec<u8> {
    message(&multi("mixed", "a", &[multi("alternative", "b", &[text("olá"), html("<p>olá</p>")]), pdf("x.pdf", MB)]))
}

#[test]
fn resposta_fora_do_esperado_termina_na_inteira() {
    let raw = with_big_file();
    for fault in [
        Fault::Nil("1.1"),
        Fault::Nil("1.1.MIME"),
        Fault::Nil("2.MIME"),
        Fault::Nil("HEADER"),
        Fault::Empty("1.2"),
        Fault::Empty("2.MIME"),
        Fault::Empty("HEADER"),
        Fault::NoStructure,
        Fault::Refuse("BODYSTRUCTURE", "NO"),
        Fault::Refuse("BODYSTRUCTURE", "BAD"),
        Fault::Refuse(".MIME]", "NO"),
        Fault::Refuse(".MIME]", "BAD"),
        Fault::Garbage,
        // Do tamanho declarado, mas fecha o multipart no meio: o parser o leria cortado.
        Fault::Tamper("1.2", "a\r\n--b--\r\nx"),
        // Uma linha só de tamanho diferente: conteúdo de outra parte, só o começo, ou string entre aspas com escapes.
        Fault::Tamper("1.1", "<p>olá</p>"),
        Fault::Tamper("1.2", "<p>o"),
        Fault::Tamper("1.2", "<p a=\\\"b\\\">olá</p>"),
        // A estrutura diz PDF e o cabeçalho da parte diz imagem.
        Fault::Tamper("2.MIME", "Content-Type: image/png\r\nContent-Disposition: attachment; filename=\"x.pdf\"\r\n\r\n"),
    ] {
        let (acc, srv, mut store, ids) = synced(&[&raw]);
        srv.lock().unwrap().fault = Some(fault);
        assert!(imap_sync::load_body(&Hub::new(), &acc, &mut store, ids[0]).unwrap(), "{fault:?}");
        stored_same(&format!("{fault:?}"), &store, ids[0], &raw);
        let (_, fetches) = asked(&srv);
        assert!(asked_whole(&srv) == 1 && fetches <= 4, "{fault:?}: {:?}", cmds(&srv));
    }
}

#[test]
fn mime_sem_linha_em_branco_e_itens_em_linhas_separadas_valem() {
    let raw = with_big_file();
    for fault in [Fault::OpenMime, Fault::Split] {
        let (acc, srv, mut store, ids) = synced(&[&raw]);
        srv.lock().unwrap().fault = Some(fault);
        assert!(imap_sync::load_body(&Hub::new(), &acc, &mut store, ids[0]).unwrap());
        stored_same(&format!("{fault:?}"), &store, ids[0], &raw);
        assert_eq!(asked_whole(&srv), 0, "{fault:?}: {:?}", cmds(&srv));
    }
}

/// O Exchange declara tamanho estimado e o Gmail diverge: em parte de várias linhas isso não tira do caminho leve.
#[test]
fn octetos_errados_em_parte_de_varias_linhas_continuam_no_leve() {
    let lines = "linha do corpo\r\n".repeat(400);
    let body = multi("alternative", "b", &[text(&lines), html(&format!("<p>\r\n{lines}</p>"))]);
    let raw = message(&multi("mixed", "a", &[body, pdf("x.pdf", MB)]));
    for skew in [37, -37] {
        let (acc, srv, mut store, ids) = synced(&[&raw]);
        srv.lock().unwrap().fault = Some(Fault::Octets(skew));
        assert!(imap_sync::load_body(&Hub::new(), &acc, &mut store, ids[0]).unwrap(), "{skew}");
        stored_same(&format!("octetos {skew}"), &store, ids[0], &raw);
        assert_eq!((asked_whole(&srv), asked(&srv).1), (0, 2), "{skew}: {:?}", cmds(&srv));
        assert!(srv.lock().unwrap().literal_bytes() < 20_000);
    }
}

#[test]
fn servidor_que_derruba_a_conexao_no_pedido_leve_ainda_abre() {
    let raw = with_big_file();
    for prefix in ["UID FETCH 1 (UID RFC822.SIZE", "UID FETCH 1 (UID BODY.PEEK[HEADER]"] {
        let (acc, srv, mut store, ids) = synced(&[&raw]);
        srv.lock().unwrap().drop_always = Some(prefix.into());
        assert!(imap_sync::load_body(&Hub::new(), &acc, &mut store, ids[0]).unwrap(), "{prefix}");
        stored_same(prefix, &store, ids[0], &raw);
        assert_eq!(asked_whole(&srv), 1);
    }
}

#[test]
fn queda_unica_no_pedido_leve_repete_leve() {
    let raw = with_big_file();
    let (acc, srv, mut store, ids) = synced(&[&raw]);
    srv.lock().unwrap().drop_on = Some("UID FETCH 1 (UID BODY.PEEK[HEADER]".into());
    assert!(imap_sync::load_body(&Hub::new(), &acc, &mut store, ids[0]).unwrap());
    assert_eq!(asked_whole(&srv), 0, "{:?}", cmds(&srv));
}

#[test]
fn apagada_entre_a_estrutura_e_as_secoes_nao_da_erro_nem_laco() {
    let raw = with_big_file();
    let (acc, srv, mut store, ids) = synced(&[&raw]);
    srv.lock().unwrap().fault = Some(Fault::Vanish);
    assert!(!imap_sync::load_body(&Hub::new(), &acc, &mut store, ids[0]).unwrap());
    assert!(!store.get(ids[0]).unwrap().unwrap().body_loaded);
    assert_eq!(asked(&srv), (1, 3), "{:?}", cmds(&srv));
}

#[test]
fn lote_misto_nao_vira_um_pedido_por_mensagem() {
    let (small, big) = (mail(1, 600), with_big_file());
    let count = |raws: &[&[u8]]| {
        let (acc, srv, mut store, ids) = synced(raws);
        assert_eq!(imap_sync::load_bodies(&Hub::new(), &acc, &mut store, &ids).unwrap().len(), raws.len());
        for (id, raw) in ids.iter().zip(raws) {
            stored_same("lote", &store, *id, raw);
        }
        asked(&srv).1
    };
    // Antes do corpo leve, todos estes lotes de 10 faziam 1 pedido.
    assert_eq!(count(&[&small[..]; 10]), 1, "só pequenas");
    assert_eq!(count(&[&big[..]; 10]), 2, "só grandes, no mesmo formato");
    let mixed: Vec<&[u8]> = (0..10).map(|i| if i % 2 == 0 { &small[..] } else { &big[..] }).collect();
    assert_eq!(count(&mixed), 3, "metade de cada");
    // Pior caso: cada grande com um formato.
    let shapes: Vec<Vec<u8>> = (1..=10)
        .map(|n| message(&multi("mixed", "a", &[vec![text("oi")], (0..n).map(|i| pdf(&format!("{i}.pdf"), 400_000 / n)).collect()].concat())))
        .collect();
    assert_eq!(count(&shapes.iter().map(Vec::as_slice).collect::<Vec<_>>()), 11, "dez formatos");
}

#[test]
fn sem_o_tamanho_no_banco_o_pedido_de_estrutura_decide() {
    let (small, big) = (mail(1, 600), with_big_file());
    let (acc, srv) = caixa(&[&small, &big]);
    // Sync em que o tamanho não veio: fica como num banco de versão anterior.
    srv.lock().unwrap().fault = Some(Fault::NoStructure);
    let mut store = Store::open_in_memory().unwrap();
    let mut ids = imap_sync::sync_mailbox(&acc, &mut store, "INBOX", None).unwrap().delta.inserted;
    ids.sort_unstable();
    srv.lock().unwrap().fault = None;
    srv.lock().unwrap().reset_counters();
    assert_eq!(imap_sync::load_bodies(&Hub::new(), &acc, &mut store, &ids).unwrap().len(), 2);
    let log = cmds(&srv);
    assert_eq!((asked(&srv).1, asked_whole(&srv)), (3, 1), "{log:?}");
    assert!(log.iter().any(|c| c == "UID FETCH 1 (UID BODY.PEEK[])"), "só a pequena veio inteira: {log:?}");
}

#[test]
fn pre_busca_nao_baixa_os_anexos() {
    let raws: Vec<Vec<u8>> = (0..12).map(|i| message(&multi("mixed", "a", &[text(&format!("corpo {i}")), pdf("x.pdf", MB)]))).collect();
    let (acc, srv, mut store, ids) = synced(&raws.iter().map(Vec::as_slice).collect::<Vec<_>>());
    let mut saved = 0;
    imap_sync::prefetch_round(&Hub::new(), &acc, &mut store, || None, |_, ids| saved += ids.len()).unwrap();
    assert_eq!(saved, 12);
    for (uid, (id, raw)) in (1u32..).zip(ids.iter().zip(&raws)) {
        stored_same("pré-busca", &store, *id, raw);
        let got = srv.lock().unwrap().literal_bytes_of(uid);
        assert!(got < 1000, "UID {uid}: {got} de {}", raw.len());
    }
    let total = srv.lock().unwrap().literal_bytes();
    println!("pré-busca de 12 x 1 MB: {total} bytes, {} UID FETCH", asked(&srv).1);
}

/// Estruturas que o remetente pode escrever para confundir: o gravado é igual ao da inteira, pelo leve ou não.
#[test]
fn estruturas_estranhas_saem_iguais_a_inteira() {
    let big = || pdf("x.pdf", MB);
    let csv = |body: &str| {
        format!("Content-Type: text/csv\r\nContent-Disposition: attachment; filename=\"a.csv\"\r\n\r\n{}{body}", "1;2\r\n".repeat(2000))
    };
    let cases = [
        ("boundary no conteúdo baixado", multi("mixed", "a", &[big(), text("antes\r\n--a--\r\ndepois")])),
        ("boundary no conteúdo pulado", multi("mixed", "a", &[text("oi"), csv("\r\n--a\r\n\r\nparte escondida"), big()])),
        ("boundary de fora dentro de um nível", multi("mixed", "a", &[multi("mixed", "b", &[text("x\r\n--a--\r\ny"), big()]), text("fim")])),
        ("mesmo boundary em dois níveis", multi("mixed", "a", &[multi("alternative", "a", &[text("oi"), html("<p>oi</p>")]), big()])),
        ("boundary vazio", multi("mixed", "", &[text("oi"), big()])),
        ("boundary com espaço nas pontas", multi("mixed", " a b ", &[text("oi"), big()])),
        ("multipart sem filhas", multi("mixed", "a", &[multi("related", "b", &[]), text("oi"), big()])),
        ("cabeçalhos dobrados e sem tipo", multi("mixed", "a", &[
            "\r\nsem cabeçalho".to_string(),
            "Content-Disposition: inline\r\n\r\nsem tipo".to_string(),
            file("Content-Type: application/pdf;\r\n\tname=\"um nome\r\n dobrado.pdf\"\r\nContent-Disposition:\r\n attachment", &bytes(1, MB)),
        ])),
        ("nome com quebra de linha", multi("mixed", "a", &[
            text("oi"),
            file("Content-Type: application/pdf\r\nContent-Disposition: attachment; filename=\"=?utf-8?Q?a=0D=0Ab.pdf?=\"", &bytes(1, MB)),
        ])),
    ];
    for (name, entity) in cases {
        open(name, &message(&entity));
    }
}

fn nested(levels: usize, leaves: Vec<String>) -> String {
    (0..levels).rev().fold(multi("mixed", "folhas", &leaves), |inside, n| multi("mixed", &format!("n{n:03}"), &[inside]))
}

/// Esqueleto forçado, com mensagem pequena: o servidor falso a reinterpreta a cada seção pedida.
fn force(raw: &[u8]) -> (Option<NewMessage>, Shared) {
    let (acc, srv) = caixa(&[raw]);
    let mut live = Live::open(&acc).unwrap();
    let light = imap_sync::light_body_on(&mut live, &acc, "INBOX", 1).unwrap();
    live.logout();
    (light, srv)
}

#[test]
fn comando_de_secoes_nunca_passa_do_limite_de_linha() {
    let mut leaves: Vec<String> = (0..120).map(|i| text(&format!("trecho {i}"))).collect();
    leaves.push(pdf("x.pdf", 5000));
    let raw = message(&nested(60, leaves));
    let (light, srv) = force(&raw);
    same("muitas seções", &light.unwrap(), &whole(&raw));
    let log = cmds(&srv);
    let longest = log.iter().map(String::len).max().unwrap();
    println!("maior comando: {longest} bytes, {} UID FETCH", asked(&srv).1);
    // Folga até os 8 KB para a etiqueta e para um lote de UIDs de 10 dígitos.
    assert!(longest < 4100 && asked(&srv).1 > 2, "{longest}: {}", asked(&srv).1);
}

#[test]
fn estrutura_enorme_ou_funda_nao_estoura_a_pilha() {
    let many: Vec<String> = (0..3000).map(|i| text(&format!("{i}"))).chain([pdf("x.pdf", 5000)]).collect();
    let (light, srv) = force(&message(&multi("mixed", "a", &many)));
    assert!(light.is_none());
    assert_eq!(asked(&srv).1, 1, "nenhuma seção pedida");
    let raw = message(&nested(100, vec![text("oi"), pdf("x.pdf", 5000)]));
    if let (Some(light), _) = force(&raw) {
        same("100 níveis", &light, &whole(&raw));
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Propriedade: qualquer árvore
// ---------------------------------------------------------------------------------------------------------------

#[derive(Debug, Clone)]
enum Node {
    Leaf { head: String, data: Vec<u8>, base64: bool },
    Inner(Box<Node>),
    Multi { kind: &'static str, boundary: String, kids: Vec<Node> },
}

fn leaf() -> impl Strategy<Value = Node> {
    let mime = proptest::sample::select(vec![
        "Content-Type: text/plain; charset=utf-8\r\n", "Content-Type: text/html; charset=utf-8\r\n", "Content-Type: text/csv\r\n",
        "Content-Type: text/x-amp-html\r\n", "Content-Type: text/calendar\r\n", "Content-Type: image/png\r\n", "Content-Type: image/heic\r\n",
        "Content-Type: application/pdf\r\n", "Content-Type: application/pkcs7-signature\r\n", "Content-Type: estranho\r\n", "",
    ]);
    let disposition = proptest::sample::select(vec![
        "", "Content-Disposition: inline\r\n", "Content-Disposition: attachment\r\n",
        "Content-Disposition: attachment; filename*=UTF-8''a%C3%A7%C3%A3o.bin\r\n", "Content-Disposition: inline; filename=\"=?utf-8?Q?a=C3=A7?=\"\r\n",
        "Content-Disposition: attachment; filename=\"ação.pdf\"\r\n",
    ]);
    let cid = proptest::sample::select(vec!["", "Content-ID: <um@x>\r\n", "Content-ID: <dois@x>\r\n"]);
    let data = prop_oneof![
        2 => Just(Vec::new()),
        6 => "[ -~áç\r\n]{0,80}".prop_map(String::into_bytes),
        2 => Just(b"<p>oi</p><img src=\"cid:um@x\"><img src=\"cid:dois@x\">".to_vec()),
        // Passa da parte pequena: as que não são do corpo ficam de fora.
        6 => (4200usize..9000, any::<u8>()).prop_map(|(n, s)| bytes(s, n).iter().map(|b| b'a' + b % 26).collect()),
    ];
    (mime, disposition, cid, data, any::<bool>()).prop_map(|(m, d, c, data, base64)| Node::Leaf { head: format!("{m}{d}{c}"), data, base64 })
}

fn multipart(kids: impl Strategy<Value = Vec<Node>>) -> impl Strategy<Value = Node> {
    let kind = proptest::sample::select(vec!["mixed", "alternative", "related", "signed", "digest", "report"]);
    (kind, "[a-zA-Z0-9'()+_,./:=?-]{1,12}( [a-z]{1,4})?", kids).prop_map(|(kind, boundary, kids)| Node::Multi { kind, boundary, kids })
}

fn tree() -> impl Strategy<Value = Node> {
    let node = leaf().prop_recursive(3, 16, 4, |inner| {
        prop_oneof![
            4 => multipart(prop::collection::vec(inner.clone(), 1..4)),
            1 => inner.prop_map(|n| Node::Inner(Box::new(n))),
        ]
    });
    multipart(prop::collection::vec(node, 1..5))
}

fn write(node: &Node, next: &mut u32, out: &mut Vec<u8>) {
    match node {
        Node::Leaf { head, data, base64 } => {
            out.extend(head.bytes());
            if *base64 {
                out.extend(format!("Content-Transfer-Encoding: base64\r\n\r\n{}", b64(data)).bytes());
            } else {
                out.extend(b"\r\n");
                out.extend(data);
            }
        }
        Node::Inner(inner) => {
            out.extend(b"Content-Type: message/rfc822\r\n\r\nSubject: interna\r\n");
            write(inner, next, out);
        }
        Node::Multi { kind, boundary, kids } => {
            *next += 1;
            // O número evita que o limite de um nível seja começo do de outro.
            let b = format!("{next}={boundary}");
            out.extend(format!("Content-Type: multipart/{kind}; boundary=\"{b}\"\r\n\r\n").bytes());
            for kid in kids {
                out.extend(format!("--{b}\r\n").bytes());
                write(kid, next, out);
                out.extend(b"\r\n");
            }
            out.extend(format!("--{b}--\r\n").bytes());
        }
    }
}

/// Uma caixa e uma sessão para todos os casos.
fn shared() -> &'static Mutex<(ImapAccount, Shared, Live)> {
    static ONE: std::sync::OnceLock<Mutex<(ImapAccount, Shared, Live)>> = std::sync::OnceLock::new();
    ONE.get_or_init(|| {
        let (acc, srv) = caixa(&[]);
        let live = Live::open(&acc).unwrap();
        Mutex::new((acc, srv, live))
    })
}

/// Quantos casos vieram pelo esqueleto e quantos pediriam a inteira.
static LIGHT: AtomicUsize = AtomicUsize::new(0);
static FULL: AtomicUsize = AtomicUsize::new(0);

proptest! {
    #![proptest_config(ProptestConfig {
        failure_persistence: Some(Box::new(proptest::test_runner::FileFailurePersistence::Direct("proptest-regressions/corpo_leve.txt"))),
        ..ProptestConfig::default()
    })]

    #[test]
    fn qualquer_arvore_da_o_mesmo_corpo_que_a_inteira(tree in tree()) {
        let mut raw = b"From: Ana <ana@exemplo.com>\r\nSubject: arvore\r\n".to_vec();
        write(&tree, &mut 0, &mut raw);
        let light = {
            let mut one = shared().lock().unwrap_or_else(|p| p.into_inner());
            let (acc, srv, live) = &mut *one;
            let uid = {
                let mut s = srv.lock().unwrap();
                s.msgs.clear();
                s.reset_counters();
                s.add_raw("INBOX", raw.clone())
            };
            imap_sync::light_body_on(live, acc, "INBOX", uid).unwrap()
        };
        let (n, m) = match &light {
            Some(light) => {
                let whole = whole(&raw);
                same("árvore", light, &whole);
                same_files("árvore", &raw, &light.attachments, &whole.attachments);
                (LIGHT.fetch_add(1, Ordering::SeqCst) + 1, FULL.load(Ordering::SeqCst))
            }
            None => (LIGHT.load(Ordering::SeqCst), FULL.fetch_add(1, Ordering::SeqCst) + 1),
        };
        if (n + m) % 256 == 0 {
            println!("esqueleto: {n}, inteira: {m}");
        }
    }
}
