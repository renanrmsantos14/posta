//! Rodada de pré-busca de corpos (`imap_sync::prefetch_round`): ordem, janelas, foco e progresso; e os lotes soltos
//! entre si (pré-busca e corpos de um fio).

use super::*;
use mail_core::{Folder, Role};
use std::collections::HashSet;
use std::path::PathBuf;
use std::time::Duration;

/// Banco em arquivo (os testes abrem uma segunda conexão no meio da rodada), apagado ao fim.
struct Db(PathBuf);

impl Db {
    fn open(&self) -> Store {
        Store::open(&self.0).unwrap()
    }
}

impl Drop for Db {
    fn drop(&mut self) {
        for ext in ["", "-wal", "-shm"] {
            std::fs::remove_file(format!("{}{ext}", self.0.display())).ok();
        }
    }
}

fn db() -> Db {
    static N: AtomicUsize = AtomicUsize::new(0);
    let name = format!("posta-prebusca-{}-{}.sqlite", std::process::id(), N.fetch_add(1, Ordering::SeqCst));
    Db(std::env::temp_dir().join(name))
}

/// Mensagem grande (a sync a deixa sem corpo), mais nova quanto maior o UID.
fn dated(uid: u32) -> Vec<u8> {
    let date = format!("Date: Sat, 7 Nov 2026 {:02}:{:02}:00 -0300", uid / 60, uid % 60);
    String::from_utf8(mail(uid, 600)).unwrap().replace("Date: Sat, 7 Nov 2026 10:00:00 -0300", &date).into_bytes()
}

fn add(srv: &Shared, folder: &str, n: usize) -> Vec<u32> {
    let mut s = srv.lock().unwrap();
    (0..n)
        .map(|_| {
            let raw = dated(s.next_uid);
            s.add_raw(folder, raw)
        })
        .collect()
}

/// Caixa com as pastas na ordem dada (cada uma mais nova que a anterior), já sincronizadas e sem corpo.
fn setup(folders: &[(&str, usize)]) -> (ImapAccount, Shared, Db, Vec<Vec<u32>>) {
    let (acc, srv, _) = start("IDLE");
    srv.lock().unwrap().real = true;
    let uids: Vec<Vec<u32>> = folders.iter().map(|(f, n)| add(&srv, f, *n)).collect();
    let db = db();
    let mut store = db.open();
    for (folder, n) in folders {
        if *n > 0 {
            imap_sync::sync_mailbox(&acc, &mut store, folder, None).unwrap();
        }
    }
    srv.lock().unwrap().reset_counters();
    (acc, srv, db, uids)
}

fn roles(store: &mut Store, acc: &ImapAccount, list: &[(Role, &str)]) {
    let folders: Vec<Folder> = list.iter().map(|(role, name)| Folder { role: *role, name: name.to_string() }).collect();
    store.set_folders(&acc.id, &folders).unwrap();
}

/// UIDs de cada `UID FETCH` de corpo inteiro, na ordem em que o servidor os recebeu.
fn fetched(srv: &Shared) -> Vec<Vec<u32>> {
    cmds(srv)
        .iter()
        .filter(|c| c.starts_with("UID FETCH") && c.ends_with("(UID BODY.PEEK[])"))
        .map(|c| c.split(' ').nth(2).unwrap().split(',').map(|u| u.parse().unwrap()).collect())
        .collect()
}

/// Os UIDs do maior para o menor, em lotes de 10 (como a rodada os pede).
fn newest_first(uids: &[u32]) -> Vec<Vec<u32>> {
    let mut u = uids.to_vec();
    u.sort_unstable_by(|a, b| b.cmp(a));
    u.chunks(10).map(<[u32]>::to_vec).collect()
}

fn missing(store: &Store, acc: &ImapAccount, folder: &str) -> Vec<u32> {
    let mut u: Vec<u32> = store.missing_in_window(&acc.id, folder, 10_000).unwrap().iter().map(|m| m.1).collect();
    u.sort_unstable();
    u
}

fn round(acc: &ImapAccount, store: &mut Store, focus: Option<&str>) -> Vec<(String, Vec<i64>)> {
    let mut batches = Vec::new();
    let focus = focus.map(str::to_string);
    imap_sync::prefetch_round(&Hub::new(), acc, store, || focus.clone(), |m, ids| batches.push((m.to_string(), ids.to_vec()))).unwrap();
    batches
}

#[test]
fn mensagem_que_chega_no_meio_da_rodada_passa_na_frente() {
    let (acc, srv, db, uids) = setup(&[("INBOX", 60)]);
    let hub = Hub::new();
    let mut new = 0;
    let mut batches = 0;
    imap_sync::prefetch_round(&hub, &acc, &mut db.open(), || None, |_, _| {
        batches += 1;
        // Depois dos 20 mais novos e de um lote de antigos, chega uma mensagem e a sync a grava.
        if batches == 3 {
            new = add(&srv, "INBOX", 1)[0];
            let mut other = db.open();
            hub.with(&acc, Kind::Cmd, |l| imap_sync::sync_on(l, &acc, &mut other, "INBOX", None)).unwrap();
        }
    })
    .unwrap();
    let old = newest_first(&uids[0]);
    let mut expected = old.clone();
    expected.insert(3, vec![new]);
    assert_eq!(fetched(&srv), expected);
    assert!(missing(&db.open(), &acc, "INBOX").is_empty());
}

#[test]
fn outra_operacao_na_sessao_de_comandos_entra_depois_de_um_lote() {
    let (acc, srv, db, _) = setup(&[("INBOX", 60)]);
    srv.lock().unwrap().delay = Duration::from_millis(40);
    let hub = Hub::new();
    let (started, wait) = std::sync::mpsc::channel::<()>();
    let at_call = std::thread::scope(|sc| {
        sc.spawn(|| {
            let mut store = db.open();
            imap_sync::prefetch_round(&hub, &acc, &mut store, || None, |_, _| {
                started.send(()).ok();
            })
            .unwrap();
        });
        wait.recv().unwrap();
        let at_call = fetched(&srv).len();
        let mut store = db.open();
        hub.with(&acc, Kind::Cmd, |l| imap_sync::sync_on(l, &acc, &mut store, "Outra", None)).unwrap();
        at_call
    });
    let log = cmds(&srv);
    let entry = log.iter().position(|c| c.starts_with("SELECT") && c.contains("Outra")).unwrap();
    let before = log[..entry].iter().filter(|c| c.ends_with("(UID BODY.PEEK[])")).count();
    assert!(before <= at_call + 1, "esperou {} lotes além do que estava no ar: {log:?}", before - at_call);
    assert_eq!(fetched(&srv).len(), 6, "a rodada segue depois");
}

#[test]
fn cada_pasta_fica_na_sua_janela() {
    let folders = [("Clientes", 105), ("Projetos", 105), ("Sent", 105), ("INBOX", 205)];
    let (acc, srv, db, uids) = setup(&folders);
    let mut store = db.open();
    roles(&mut store, &acc, &[(Role::Sent, "Sent")]);
    let batches = round(&acc, &mut store, None);
    // Entrada (200), Enviados (100) e as pastas, a de mensagem mais recente primeiro (100 cada).
    let order: Vec<&str> = batches.iter().map(|(m, _)| m.as_str()).collect();
    let expected = [vec!["INBOX"; 20], vec!["Sent"; 10], vec!["Projetos"; 10], vec!["Clientes"; 10]].concat();
    assert_eq!(order, expected);
    for ((folder, _), uids) in folders.iter().zip(&uids) {
        assert_eq!(missing(&store, &acc, folder), uids[..5], "{folder}: só o que passa da janela");
    }
    srv.lock().unwrap().reset_counters();
    assert!(round(&acc, &mut store, None).is_empty());
    assert!(cmds(&srv).is_empty(), "segunda rodada não toca no servidor: {:?}", cmds(&srv));
}

#[test]
fn pasta_em_foco_vem_depois_dos_20_da_entrada_e_a_troca_vale_no_lote_seguinte() {
    let (acc, srv, db, uids) = setup(&[("A", 30), ("B", 30), ("INBOX", 40)]);
    let mut store = db.open();
    let focus = Mutex::new("A".to_string());
    let mut batches = 0;
    imap_sync::prefetch_round(&Hub::new(), &acc, &mut store, || Some(focus.lock().unwrap().clone()), |_, _| {
        batches += 1;
        if batches == 3 {
            *focus.lock().unwrap() = "B".to_string();
        }
    })
    .unwrap();
    let (a, b, inbox) = (newest_first(&uids[0]), newest_first(&uids[1]), newest_first(&uids[2]));
    let expected: Vec<Vec<u32>> =
        [&inbox[0], &inbox[1], &a[0], &b[0], &b[1], &b[2], &inbox[2], &inbox[3], &a[1], &a[2]].into_iter().cloned().collect();
    assert_eq!(fetched(&srv), expected);
}

#[test]
fn foco_na_entrada_usa_a_janela_da_pasta_e_depois_a_da_entrada() {
    let (acc, srv, db, uids) = setup(&[("A", 5), ("INBOX", 30)]);
    round(&acc, &mut db.open(), Some("INBOX"));
    assert_eq!(fetched(&srv), [newest_first(&uids[1]), newest_first(&uids[0])].concat());
}

#[test]
fn lixeira_spam_e_rascunhos_nunca_entram_nem_em_foco() {
    let (acc, srv, db, uids) = setup(&[("Lixo", 3), ("Spam", 3), ("INBOX.Rascunhos", 3), ("[Gmail]/Drafts", 3), ("INBOX", 2)]);
    let mut store = db.open();
    roles(&mut store, &acc, &[(Role::Trash, "Lixo"), (Role::Junk, "Spam")]);
    for focus in [None, Some("Lixo"), Some("Spam"), Some("INBOX.Rascunhos")] {
        round(&acc, &mut store, focus);
    }
    assert_eq!(fetched(&srv), newest_first(&uids[4]));
    assert!(!cmds(&srv).iter().any(|c| c.starts_with("SELECT") && !c.contains("INBOX\"") && !c.ends_with("INBOX")), "{:?}", cmds(&srv));
}

#[test]
fn apagadas_no_servidor_nao_prendem_a_rodada_nem_sao_pedidas_de_novo() {
    let (acc, srv, db, uids) = setup(&[("INBOX", 2), ("A", 15)]);
    srv.lock().unwrap().others.get_mut("A").unwrap().clear();
    let mut store = db.open();
    round(&acc, &mut store, None);
    let all = fetched(&srv);
    assert_eq!(all, [newest_first(&uids[0]), newest_first(&uids[1])].concat());
    assert_eq!(all.iter().collect::<HashSet<_>>().len(), all.len());
    assert_eq!(missing(&store, &acc, "A").len(), 15);
}

#[test]
fn erro_de_rede_para_a_rodada_e_a_seguinte_continua() {
    let (acc, srv, db, uids) = setup(&[("A", 3), ("INBOX", 12)]);
    let mut store = db.open();
    srv.lock().unwrap().drop_always = Some("SELECT \"A\"".into());
    let mut saved = 0;
    let e = imap_sync::prefetch_round(&Hub::new(), &acc, &mut store, || None, |_, ids| saved += ids.len()).unwrap_err();
    assert!(e.is_network(), "{e}");
    assert_eq!(saved, 12);
    assert!(missing(&store, &acc, "INBOX").is_empty());
    srv.lock().unwrap().drop_always = None;
    srv.lock().unwrap().reset_counters();
    round(&acc, &mut store, None);
    assert_eq!(fetched(&srv), newest_first(&uids[0]));
}

#[test]
fn corpo_baixado_por_outro_caminho_no_meio_da_rodada_nao_e_pedido_de_novo() {
    let (acc, srv, db, uids) = setup(&[("INBOX", 25)]);
    let hub = Hub::new();
    let oldest = uids[0][0];
    let mut opened = false;
    imap_sync::prefetch_round(&hub, &acc, &mut db.open(), || None, |_, _| {
        if !std::mem::replace(&mut opened, true) {
            let mut other = db.open();
            let id = other.missing_in_window(&acc.id, "INBOX", 100).unwrap().iter().find(|m| m.1 == oldest).unwrap().0;
            assert!(imap_sync::load_body(&hub, &acc, &mut other, id).unwrap());
        }
    })
    .unwrap();
    assert_eq!(fetched(&srv).concat().iter().filter(|u| **u == oldest).count(), 1);
}

#[test]
fn conta_sem_mensagens_nao_abre_conexao_e_cada_conta_tem_a_sua_rodada() {
    let (acc, srv, db, uids) = setup(&[("INBOX", 12)]);
    let (mut empty, empty_srv, count) = start("IDLE");
    empty.id = "vazia".into();
    assert!(round(&empty, &mut db.open(), None).is_empty());
    assert_eq!(count.load(Ordering::SeqCst), 0);

    let other = add(&empty_srv, "INBOX", 3);
    empty_srv.lock().unwrap().real = true;
    imap_sync::sync_mailbox(&empty, &mut db.open(), "INBOX", None).unwrap();
    empty_srv.lock().unwrap().reset_counters();
    let hub = Hub::new();
    std::thread::scope(|sc| {
        for a in [&acc, &empty] {
            let (hub, db) = (&hub, &db);
            sc.spawn(move || imap_sync::prefetch_round(hub, a, &mut db.open(), || None, |_, _| {}).unwrap());
        }
    });
    assert_eq!(fetched(&srv), newest_first(&uids[0]));
    assert_eq!(fetched(&empty_srv), newest_first(&other));
}

#[test]
fn uidvalidity_diferente_no_banco_refaz_o_select_antes_de_ler() {
    let (acc, srv, db, uids) = setup(&[("INBOX", 2)]);
    let mut live = Live::open(&acc).unwrap();
    imap_sync::fetch_raw_on(&mut live, "INBOX", Some(7), uids[0][0]).unwrap();
    srv.lock().unwrap().reset_counters();
    // A mesma do `SELECT`, ou desconhecida no banco: não repete.
    for known in [Some(7), None] {
        imap_sync::fetch_raw_on(&mut live, "INBOX", known, uids[0][0]).unwrap();
    }
    assert_eq!(srv.lock().unwrap().count("SELECT"), 0);
    // A pasta foi recriada e a sync (em outra sessão) já gravou a nova UIDVALIDITY.
    srv.lock().unwrap().validity = 8;
    let mut store = db.open();
    imap_sync::sync_mailbox(&acc, &mut store, "INBOX", None).unwrap();
    srv.lock().unwrap().reset_counters();
    let id = store.missing_in_window(&acc.id, "INBOX", 1).unwrap()[0].0;
    assert!(imap_sync::load_body_on(&mut live, &acc, &mut store, id).unwrap());
    let log = cmds(&srv);
    assert_eq!(log.len(), 2, "{log:?}");
    assert!(log[0].starts_with("SELECT") && log[1].starts_with("UID FETCH"), "{log:?}");
    live.logout();
}

#[test]
fn pasta_recriada_e_ainda_nao_sincronizada_nao_grava_corpo_de_outra_mensagem() {
    let (acc, srv, db, _) = setup(&[("INBOX", 2)]);
    srv.lock().unwrap().validity = 8;
    let mut store = db.open();
    let e = imap_sync::prefetch_round(&Hub::new(), &acc, &mut store, || None, |_, _| panic!("gravou corpo")).unwrap_err();
    assert!(!e.is_network(), "{e}");
    assert!(fetched(&srv).is_empty(), "{:?}", cmds(&srv));
    assert_eq!(missing(&store, &acc, "INBOX").len(), 2);
}

#[test]
fn outra_leitura_entra_entre_dois_lotes_do_fio() {
    let (acc, srv, db, uids) = setup(&[("A", 1), ("INBOX", 25)]);
    let store = db.open();
    let ids: Vec<i64> = store.missing_in_window(&acc.id, "INBOX", 100).unwrap().iter().map(|m| m.0).collect();
    srv.lock().unwrap().delay = Duration::from_millis(60);
    let hub = Hub::new();
    let at_call = std::thread::scope(|sc| {
        sc.spawn(|| assert_eq!(imap_sync::load_bodies(&hub, &acc, &mut db.open(), &ids).unwrap().len(), 25));
        while fetched(&srv).is_empty() {
            std::thread::sleep(Duration::from_millis(2));
        }
        let at_call = fetched(&srv).len();
        let mut other = db.open();
        let id = other.missing_in_window(&acc.id, "A", 1).unwrap()[0].0;
        assert!(hub.with(&acc, Kind::Read, |l| imap_sync::load_body_on(l, &acc, &mut other, id)).unwrap());
        at_call
    });
    let all = fetched(&srv);
    assert_eq!(all.iter().filter(|u| **u != vec![uids[0][0]]).count(), 3, "25 ids, três lotes: {all:?}");
    let position = all.iter().position(|u| *u == vec![uids[0][0]]).unwrap();
    assert!(position <= at_call && position < 3, "a outra leitura esperou o fio inteiro: {all:?}");
}
