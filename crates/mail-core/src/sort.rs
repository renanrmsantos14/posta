//! Ordem da lista de mensagens: Data (padrão), Remetente, Assunto e Tamanho, crescente ou decrescente.
//!
//! O caminho padrão (Data, mais recente primeiro) segue no índice `messages_by_top` e no cursor `fixada:data:id` de sempre.
//! As demais ordens calculam a chave na consulta (`plain(...)` já existe no banco) e paginam por cursor próprio,
//! `x:fixada:id:tipo:valor`, comparando `(chave, id)` no sentido da ordem, sem OFFSET: não repete nem pula linha.
//! Fixadas ficam no topo em qualquer ordem.

use crate::{Error, Result};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum SortKey {
    #[default]
    Date,
    Sender,
    Subject,
    Size,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Sort {
    pub key: SortKey,
    /// Decrescente: mais recente, Z→A, maior primeiro.
    pub desc: bool,
}

impl Default for Sort {
    fn default() -> Self {
        Self { key: SortKey::Date, desc: true }
    }
}

/// Valor da chave de ordem de uma linha (inteiro para data e tamanho, texto para remetente e assunto).
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub enum Key {
    Int(i64),
    Text(String),
}

impl Key {
    pub fn from_value(v: rusqlite::types::Value) -> Self {
        use rusqlite::types::Value as V;
        match v {
            V::Integer(i) => Key::Int(i),
            V::Text(t) => Key::Text(t),
            V::Real(f) => Key::Int(f as i64),
            V::Null | V::Blob(_) => Key::Text(String::new()),
        }
    }

    pub fn to_value(&self) -> rusqlite::types::Value {
        match self {
            Key::Int(i) => rusqlite::types::Value::Integer(*i),
            Key::Text(t) => rusqlite::types::Value::Text(t.clone()),
        }
    }
}

/// Posição de uma linha na ordem da lista: de onde a próxima página continua (exclusivo).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Pos {
    pub pinned: bool,
    pub key: Key,
    pub id: i64,
}

impl Sort {
    /// `data:desc` (padrão), `remetente:asc`, `assunto:desc`, `tamanho:desc`; `None` ou texto inválido = padrão.
    pub fn parse(s: Option<&str>) -> Self {
        let Some(s) = s else { return Self::default() };
        let (k, d) = s.split_once(':').unwrap_or((s, "desc"));
        let key = match k {
            "sender" | "remetente" => SortKey::Sender,
            "subject" | "assunto" => SortKey::Subject,
            "size" | "tamanho" => SortKey::Size,
            _ => SortKey::Date,
        };
        Self { key, desc: d != "asc" }
    }

    pub fn encode(&self) -> String {
        let k = match self.key {
            SortKey::Date => "date",
            SortKey::Sender => "sender",
            SortKey::Subject => "subject",
            SortKey::Size => "size",
        };
        format!("{k}:{}", if self.desc { "desc" } else { "asc" })
    }

    /// Data decrescente: o caminho do índice `messages_by_top`.
    pub fn is_default(&self) -> bool {
        *self == Self::default()
    }

    /// Expressão SQL da chave (a linha é `m`). Remetente e assunto sem maiúsculas nem acento; "Re:"/"Enc:" já saíram
    /// do `subject_key`. Sem nome, o remetente vale pelo endereço.
    pub fn key_expr(&self) -> &'static str {
        match self.key {
            SortKey::Date => "m.visible_date",
            SortKey::Sender => "plain(CASE WHEN m.from_name <> '' THEN m.from_name ELSE m.from_addr END)",
            SortKey::Subject => "plain(m.subject_key)",
            SortKey::Size => "m.size",
        }
    }

    /// Chave de ordem das listas que não fixam (estrela, categoria): `m.date` na data, para manter o plano de hoje.
    fn plain_key_expr(&self) -> &'static str {
        match self.key {
            SortKey::Date => "m.date",
            _ => self.key_expr(),
        }
    }

    /// `ORDER BY` sem fixadas (estrela e categorias): `chave, id` no sentido da ordem.
    pub fn order_plain(&self) -> String {
        let dir = if self.desc { "DESC" } else { "ASC" };
        format!("ORDER BY {} {dir}, m.id {dir}", self.plain_key_expr())
    }

    /// `ORDER BY` com fixadas no topo.
    pub fn order_top(&self) -> String {
        let dir = if self.desc { "DESC" } else { "ASC" };
        format!("ORDER BY m.pinned DESC, {} {dir}, m.id {dir}", self.key_expr())
    }

    /// Condição "depois da posição" com os parâmetros `?p` (fixada), `?k` (chave) e `?i` (id) já numerados.
    pub fn after(&self, p: usize, k: usize, i: usize) -> String {
        let op = if self.desc { "<" } else { ">" };
        format!("AND (m.pinned < ?{p} OR (m.pinned = ?{p} AND ({}, m.id) {op} (?{k}, ?{i})))", self.key_expr())
    }

    /// Compara duas linhas na ordem da lista (para juntar pastas de várias contas).
    pub fn cmp_rows(&self, a: (bool, &Key, i64), b: (bool, &Key, i64)) -> std::cmp::Ordering {
        let by = (a.1, a.2).cmp(&(b.1, b.2));
        let by = if self.desc { by.reverse() } else { by };
        b.0.cmp(&a.0).then(by)
    }

    pub fn encode_pos(&self, p: &Pos) -> String {
        if self.is_default() {
            if let Key::Int(d) = p.key {
                return format!("{}:{}:{}", p.pinned as u8, d, p.id);
            }
        }
        let (t, v) = match &p.key {
            Key::Int(i) => ('i', i.to_string()),
            Key::Text(s) => ('t', s.clone()),
        };
        format!("x:{}:{}:{t}:{v}", p.pinned as u8, p.id)
    }

    pub fn decode_pos(&self, s: &str) -> Result<Pos> {
        let bad = || Error::Invalid("cursor inválido".into());
        if self.is_default() {
            let c = crate::Cursor::decode(s).ok_or_else(bad)?;
            return Ok(Pos { pinned: c.pinned, key: Key::Int(c.visible_date), id: c.id });
        }
        let mut it = s.splitn(5, ':');
        if it.next() != Some("x") {
            return Err(bad());
        }
        let pinned = it.next().and_then(|v| v.parse::<u8>().ok()).ok_or_else(bad)? != 0;
        let id = it.next().and_then(|v| v.parse().ok()).ok_or_else(bad)?;
        let key = match (it.next(), it.next()) {
            (Some("i"), Some(v)) => Key::Int(v.parse().map_err(|_| bad())?),
            (Some("t"), Some(v)) => Key::Text(v.to_string()),
            _ => return Err(bad()),
        };
        Ok(Pos { pinned, key, id })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_e_encode() {
        assert!(Sort::parse(None).is_default());
        assert_eq!(Sort::parse(Some("sender:asc")), Sort { key: SortKey::Sender, desc: false });
        assert_eq!(Sort::parse(Some("size:desc")).encode(), "size:desc");
        assert!(Sort::parse(Some("lixo")).is_default());
        assert!(!Sort::parse(Some("date:asc")).is_default());
    }

    #[test]
    fn cursor_de_texto_com_dois_pontos() {
        let s = Sort { key: SortKey::Subject, desc: false };
        let p = Pos { pinned: true, key: Key::Text("a:b:c".into()), id: 7 };
        assert_eq!(s.decode_pos(&s.encode_pos(&p)).unwrap(), p);
        assert!(s.decode_pos("1:2:3").is_err(), "cursor do padrão não vale em outra ordem");
    }

    #[test]
    fn cursor_padrao_mantem_o_formato_antigo() {
        let s = Sort::default();
        let p = Pos { pinned: false, key: Key::Int(100), id: 5 };
        assert_eq!(s.encode_pos(&p), "0:100:5");
        assert_eq!(s.decode_pos("0:100:5").unwrap(), p);
    }

    use crate::folders::{Folder, Role};
    use crate::store::{NewMessage, Store};

    fn nm(uid: u32, name: &str, addr: &str, subject: &str, date: i64, size: u32) -> NewMessage {
        NewMessage { uid, from_name: name.into(), from_addr: addr.into(), subject: subject.into(), date, size: Some(size), message_id: format!("{uid}@t"), ..Default::default() }
    }

    fn store() -> Store {
        let mut s = Store::open_in_memory().unwrap();
        for a in ["a", "b"] {
            s.set_folders(a, &[Folder { role: Role::Inbox, name: "INBOX".into() }]).unwrap();
        }
        s
    }

    fn sort(k: SortKey, desc: bool) -> Sort {
        Sort { key: k, desc }
    }

    fn subjects(l: &[crate::MessageSummary]) -> Vec<&str> {
        l.iter().map(|m| m.subject.as_str()).collect()
    }

    #[test]
    fn remetente_ignora_maiuscula_e_acento_e_inverte() {
        let mut s = store();
        s.insert_messages("a", "INBOX", &[
            nm(1, "zélia", "z@x", "s1", 10, 1),
            nm(2, "Ângela", "a@x", "s2", 20, 1),
            nm(3, "beto", "b@x", "s3", 30, 1),
            nm(4, "", "carla@x", "s4", 40, 1), // sem nome: vale pelo endereço
            nm(5, "ALICE", "al@x", "s5", 50, 1),
        ]).unwrap();
        let asc = s.list_folder_sorted(Role::Inbox, sort(SortKey::Sender, false), 50, 0).unwrap();
        assert_eq!(subjects(&asc), ["s5", "s2", "s3", "s4", "s1"]); // alice, angela, beto, carla (endereço), zelia
        let desc = s.list_folder_sorted(Role::Inbox, sort(SortKey::Sender, true), 50, 0).unwrap();
        let mut rev = subjects(&asc);
        rev.reverse();
        assert_eq!(subjects(&desc), rev);
    }

    #[test]
    fn assunto_ignora_re_enc_acento_e_vazio_vai_primeiro() {
        let mut s = store();
        s.insert_messages("a", "INBOX", &[
            nm(1, "x", "x@x", "Re: Zebra", 10, 1),
            nm(2, "x", "x@x", "Enc: árvore", 20, 1),
            nm(3, "x", "x@x", "banana", 30, 1),
            nm(4, "x", "x@x", "", 40, 1),
            nm(5, "x", "x@x", "RE: re: Abacate", 50, 1),
        ]).unwrap();
        let asc = s.list_folder_sorted(Role::Inbox, sort(SortKey::Subject, false), 50, 0).unwrap();
        assert_eq!(subjects(&asc), ["", "RE: re: Abacate", "Enc: árvore", "banana", "Re: Zebra"]);
    }

    #[test]
    fn tamanho_decrescente_traz_a_maior_primeiro_e_zero_fica_no_fim() {
        let mut s = store();
        s.insert_messages("a", "INBOX", &[
            nm(1, "x", "x@x", "pequena", 10, 1_000),
            nm(2, "x", "x@x", "grande", 20, 9_000_000),
            nm(3, "x", "x@x", "ainda sem tamanho", 30, 0),
            nm(4, "x", "x@x", "media", 40, 50_000),
        ]).unwrap();
        let d = s.list_folder_sorted(Role::Inbox, sort(SortKey::Size, true), 50, 0).unwrap();
        assert_eq!(subjects(&d), ["grande", "media", "pequena", "ainda sem tamanho"]);
        assert_eq!(d[0].size, 9_000_000);
        // O sync completa os tamanhos que faltam: só os com size = 0 são pedidos.
        assert_eq!(s.unsized_uids("a", "INBOX", 10).unwrap(), vec![3]);
        s.set_sizes("a", "INBOX", &[(3, 70_000)]).unwrap();
        assert!(s.unsized_uids("a", "INBOX", 10).unwrap().is_empty());
        let d = s.list_folder_sorted(Role::Inbox, sort(SortKey::Size, true), 50, 0).unwrap();
        assert_eq!(d[1].subject, "ainda sem tamanho");
    }

    #[test]
    fn fixadas_ficam_no_topo_em_qualquer_ordem() {
        let mut s = store();
        s.insert_messages("a", "INBOX", &(1..=6u32).map(|u| nm(u, "x", "x@x", &format!("m{u}"), u as i64 * 10, u * 100)).collect::<Vec<_>>()).unwrap();
        let id2 = s.list_folder(Role::Inbox, 50, 0).unwrap().iter().find(|m| m.subject == "m2").unwrap().id;
        s.set_pinned(&[id2], true).unwrap();
        for desc in [true, false] {
            for k in [SortKey::Date, SortKey::Sender, SortKey::Subject, SortKey::Size] {
                let l = s.list_folder_sorted(Role::Inbox, sort(k, desc), 50, 0).unwrap();
                assert_eq!(l[0].subject, "m2", "{k:?} {desc}");
                assert_eq!(l.len(), 6);
            }
        }
        let a = s.list_folder_sorted(Role::Inbox, sort(SortKey::Size, false), 50, 0).unwrap();
        assert_eq!(subjects(&a), ["m2", "m1", "m3", "m4", "m5", "m6"]);
    }

    /// Três páginas (ou mais) em cada ordem: sem repetir nem pular, e igual à lista inteira de uma vez; duas contas juntas.
    #[test]
    fn paginacao_estavel_em_todas_as_ordens_com_duas_contas() {
        let mut s = store();
        for (acc, base) in [("a", 0u32), ("b", 1000)] {
            // Valores repetidos de propósito (empate de chave): o id desempata.
            let msgs: Vec<_> = (1..=45u32)
                .map(|u| nm(base + u, ["Ana", "bia", "Caio", "ana"][(u % 4) as usize], "x@x", &format!("Re: assunto {}", u % 7), (u % 5) as i64, (u % 9) * 100))
                .collect();
            s.insert_messages(acc, "INBOX", &msgs).unwrap();
        }
        let all = s.list_folder(Role::Inbox, 500, 0).unwrap();
        s.set_pinned(&[all[10].id, all[55].id], true).unwrap();
        for k in [SortKey::Date, SortKey::Sender, SortKey::Subject, SortKey::Size] {
            for desc in [true, false] {
                let so = sort(k, desc);
                let whole: Vec<i64> = s.list_folder_sorted(Role::Inbox, so, 500, 0).unwrap().iter().map(|m| m.id).collect();
                assert_eq!(whole.len(), 90);
                let mut got = Vec::new();
                let mut cursor: Option<String> = None;
                let mut pages = 0;
                loop {
                    let p = s.list_folder_page_sorted(Role::Inbox, so, cursor.as_deref(), 20).unwrap();
                    got.extend(p.items.iter().map(|m| m.id));
                    pages += 1;
                    match p.next {
                        Some(c) => cursor = Some(c),
                        None => break,
                    }
                }
                assert!(pages >= 3, "{k:?} {desc}");
                assert_eq!(got, whole, "{k:?} desc={desc}");
                // Janela por offset (listas virtuais) igual à lista inteira.
                let win: Vec<i64> = s.list_folder_sorted(Role::Inbox, so, 30, 30).unwrap().iter().map(|m| m.id).collect();
                assert_eq!(win, whole[30..60]);
            }
        }
    }

    #[test]
    fn cursor_de_outra_ordem_e_recusado_e_pasta_vazia_nao_quebra() {
        let s = store();
        let so = sort(SortKey::Subject, true);
        let p = s.list_folder_page_sorted(Role::Inbox, so, None, 10).unwrap();
        assert!(p.items.is_empty() && p.next.is_none());
        assert!(s.list_folder_page_sorted(Role::Inbox, so, Some("0:1:2"), 10).is_err());
    }

    #[test]
    fn estrela_e_categoria_aceitam_a_ordem() {
        let mut s = store();
        let mut a = nm(1, "x", "x@x", "bbb", 10, 5);
        a.flagged = true;
        let mut b = nm(2, "x", "x@x", "aaa", 20, 9);
        b.flagged = true;
        s.insert_messages("a", "INBOX", &[a, b]).unwrap();
        let l = s.list_starred_sorted(sort(SortKey::Subject, false), 10, 0).unwrap();
        assert_eq!(subjects(&l), ["aaa", "bbb"]);
        let l = s.list_starred_sorted(Sort::default(), 10, 0).unwrap();
        assert_eq!(subjects(&l), ["aaa", "bbb"]);
        let l = s.list_starred_sorted(sort(SortKey::Size, false), 10, 0).unwrap();
        assert_eq!(subjects(&l), ["bbb", "aaa"]);
    }

    /// Fora da data a chave é calculada na consulta (sem índice): mede o custo de uma página em pasta grande e
    /// confere que a padrão (índice `messages_by_top`) continua muito mais barata. Limites folgados: build de debug.
    #[test]
    fn custo_de_uma_pagina_em_30_mil_mensagens() {
        let mut s = store();
        let msgs: Vec<_> = (1..=30_000u32)
            .map(|u| nm(u, ["Ana", "bia", "Caio", "Zélia"][(u % 4) as usize], "x@x", &format!("Assunto {}", u % 997), 1_000 + (u % 5000) as i64, (u % 300) * 1000))
            .collect();
        s.insert_messages("a", "INBOX", &msgs).unwrap();
        let time = |so: Sort| {
            let t = std::time::Instant::now();
            let first = s.list_folder_page_sorted(Role::Inbox, so, None, 100).unwrap();
            let second = s.list_folder_page_sorted(Role::Inbox, so, first.next.as_deref(), 100).unwrap();
            assert_eq!(second.items.len(), 100);
            t.elapsed() / 2
        };
        let base = time(Sort::default());
        for (k, name) in [(SortKey::Sender, "remetente"), (SortKey::Subject, "assunto"), (SortKey::Size, "tamanho")] {
            let d = time(sort(k, false));
            eprintln!("30k msgs, página de 100 por {name}: {d:?} (data/índice: {base:?})");
            assert!(d < std::time::Duration::from_millis(1500), "{name}: {d:?}");
        }
        assert!(base < std::time::Duration::from_millis(50), "o padrão não pode ficar mais lento: {base:?}");
    }
}
