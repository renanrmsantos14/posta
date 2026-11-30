//! Tabela `contas_detectadas`: as contas achadas nos e-mails, com o estado que o usuário deu (paga, ignorada).
//! É dado do usuário, não cópia do servidor: fica de fora da recriação do cache e é única por (conta, código),
//! então o mesmo boleto reenviado, movido de pasta ou baixado de novo não volta a aparecer depois de pago.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use super::cash::{CashBill, CashSent, CashSink};
use super::date::{sp_day, Ymd};
use super::Kind;
#[cfg(test)]
use super::Found;
use crate::store::{NewMessage, Store};
use crate::Result;

pub(crate) const SQL: &str = "
CREATE TABLE IF NOT EXISTS contas_detectadas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account TEXT NOT NULL,
  code TEXT NOT NULL,
  kind TEXT NOT NULL,
  pix TEXT,
  amount INTEGER,
  due TEXT,
  payee TEXT,
  bank TEXT,
  message_id TEXT NOT NULL DEFAULT '',
  mailbox TEXT NOT NULL DEFAULT '',
  uid INTEGER NOT NULL DEFAULT 0,
  from_name TEXT NOT NULL DEFAULT '',
  from_addr TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  received INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'paga', 'ignorada')),
  status_at INTEGER,
  cash_ref TEXT,
  cash_at INTEGER,
  UNIQUE (account, code)
);
CREATE INDEX IF NOT EXISTS contas_por_estado ON contas_detectadas (status, due);
";

/// Pastas onde boleto não vira conta: golpe chega no Spam, a Lixeira é o que o usuário descartou e o que eu
/// enviei não é cobrança para mim.
const SKIP_ROLES: &str = "('junk', 'trash', 'sent')";

fn skipped(conn: &Connection, account: &str, mailbox: &str) -> Result<bool> {
    Ok(conn
        .query_row(
            &format!("SELECT 1 FROM folders WHERE account = ?1 AND name = ?2 AND role IN {SKIP_ROLES}"),
            params![account, mailbox],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

/// Grava as contas achadas numa mensagem. Já existe (mesmo código na conta): só completa o que faltava, sem mexer
/// no estado (paga continua paga).
pub(crate) fn record(conn: &Connection, account: &str, mailbox: &str, m: &NewMessage) -> Result<()> {
    if m.bills.is_empty() || skipped(conn, account, mailbox)? {
        return Ok(());
    }
    let mut st = conn.prepare_cached(
        "INSERT INTO contas_detectadas
           (account, code, kind, pix, amount, due, payee, bank, message_id, mailbox, uid, from_name, from_addr, subject, received)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
         ON CONFLICT (account, code) DO UPDATE SET
           pix = COALESCE(pix, excluded.pix), amount = COALESCE(amount, excluded.amount),
           due = COALESCE(due, excluded.due), payee = COALESCE(payee, excluded.payee),
           mailbox = excluded.mailbox, uid = excluded.uid",
    )?;
    for f in &m.bills {
        st.execute(params![
            account,
            f.code,
            f.kind.as_str(),
            f.pix,
            f.amount,
            f.due.map(Ymd::iso),
            f.payee,
            f.bank,
            m.message_id,
            mailbox,
            m.uid,
            m.from_name,
            m.from_addr,
            m.subject,
            m.date
        ])?;
    }
    Ok(())
}

/// Uma conta como a UI mostra.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Bill {
    pub id: i64,
    pub account: String,
    pub kind: Kind,
    pub code: String,
    pub pix: Option<String>,
    pub amount: Option<i64>,
    /// `AAAA-MM-DD`.
    pub due: Option<String>,
    pub payee: Option<String>,
    pub bank: Option<String>,
    pub bank_name: Option<String>,
    pub from_name: String,
    pub from_addr: String,
    pub subject: String,
    pub received: i64,
    pub status: String,
    pub cash_ref: Option<String>,
    /// Id local do e-mail de origem, para abrir; `None` se ele saiu do cache.
    pub message: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq, Default)]
pub struct Radar {
    /// Vencidas (até 30 dias), vencendo em até 7 dias e as sem vencimento chegadas nos últimos 7 dias.
    pub week: Vec<Bill>,
    /// Vencem depois dos próximos 7 dias (até 60).
    pub later: Vec<Bill>,
    /// Soma da semana em centavos (contas sem valor ficam fora da soma).
    pub week_total: i64,
    /// Soma do depois, idem.
    pub later_total: i64,
}

const BILL_COLS: &str = "c.id, c.account, c.kind, c.code, c.pix, c.amount, c.due, c.payee, c.bank, c.from_name, c.from_addr,
    c.subject, c.received, c.status, c.cash_ref,
    COALESCE(
      (SELECT m.id FROM messages m WHERE c.message_id <> '' AND m.account = c.account AND m.message_id = c.message_id
       ORDER BY (m.mailbox = c.mailbox) DESC LIMIT 1),
      (SELECT m.id FROM messages m WHERE m.account = c.account AND m.mailbox = c.mailbox AND m.uid = c.uid))";

fn bill_row(r: &rusqlite::Row) -> rusqlite::Result<Bill> {
    let bank: Option<String> = r.get(8)?;
    Ok(Bill {
        id: r.get(0)?,
        account: r.get(1)?,
        kind: Kind::parse(&r.get::<_, String>(2)?),
        code: r.get(3)?,
        pix: r.get(4)?,
        amount: r.get(5)?,
        due: r.get(6)?,
        payee: r.get(7)?,
        bank_name: bank.as_deref().and_then(super::boleto::nome_banco).map(str::to_string),
        bank,
        from_name: r.get(9)?,
        from_addr: r.get(10)?,
        subject: r.get(11)?,
        received: r.get(12)?,
        status: r.get(13)?,
        cash_ref: r.get(14)?,
        message: r.get(15)?,
    })
}

/// Janela do radar: vencidas há até 30 dias, a semana (7) e o depois (até 60).
const OVERDUE_DAYS: i64 = 30;
const WEEK_DAYS: i64 = 7;
const LATER_DAYS: i64 = 60;

impl Store {
    /// Varre o texto das mensagens recentes que já estavam no banco antes do radar existir (os PDFs anexados
    /// delas não ficam guardados: só o corpo conta). Roda na migração, com a tabela vazia. Devolve quantas achou.
    pub(crate) fn radar_backfill(&self, now: i64) -> Result<usize> {
        let since = now - 60 * 86_400;
        let rows: Vec<(String, String, NewMessage)> = {
            let mut st = self.conn.prepare(&format!(
                "SELECT m.account, m.mailbox, m.uid, m.message_id, m.from_name, m.from_addr, m.subject, m.date, m.body_text
                 FROM messages m
                 WHERE m.date >= ?1 AND m.body_loaded = 1
                   AND (m.body_text GLOB '*[0-9][0-9][0-9][0-9][0-9]*' OR m.body_text LIKE '%000201%')
                   AND NOT EXISTS (SELECT 1 FROM folders f WHERE f.account = m.account AND f.name = m.mailbox AND f.role IN {SKIP_ROLES})"
            ))?;
            let it = st.query_map(params![since], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    NewMessage {
                        uid: r.get(2)?,
                        message_id: r.get(3)?,
                        from_name: r.get(4)?,
                        from_addr: r.get(5)?,
                        subject: r.get(6)?,
                        date: r.get(7)?,
                        body_text: r.get(8)?,
                        ..Default::default()
                    },
                ))
            })?;
            it.collect::<rusqlite::Result<_>>()?
        };
        let mut found = 0;
        for (account, mailbox, mut m) in rows {
            m.bills = super::scan_text(&m.body_text, sp_day(m.date));
            found += m.bills.len();
            record(&self.conn, &account, &mailbox, &m)?;
        }
        Ok(found)
    }

    /// O radar: contas em aberto desta semana e das próximas.
    pub fn radar_list(&self, now: i64) -> Result<Radar> {
        let today = sp_day(now);
        let iso = |d: i64| Ymd::from_days(d).iso();
        let mut st = self.conn.prepare_cached(&format!(
            "SELECT {BILL_COLS} FROM contas_detectadas c
             WHERE c.status = 'aberta'
               AND (c.due BETWEEN ?1 AND ?2 OR (c.due IS NULL AND c.received >= ?3))
               -- A mensagem de origem foi para o Spam ou a Lixeira depois (golpe marcado como spam): some enquanto
               -- não houver cópia noutra pasta. Não muda o estado; voltando para a Entrada, reaparece.
               AND NOT (c.message_id <> ''
                 AND EXISTS (SELECT 1 FROM messages m JOIN folders f ON f.account = m.account AND f.name = m.mailbox
                             WHERE m.account = c.account AND m.message_id = c.message_id AND f.role IN {SKIP_ROLES})
                 AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.account = c.account AND m.message_id = c.message_id
                             AND NOT EXISTS (SELECT 1 FROM folders f WHERE f.account = m.account AND f.name = m.mailbox
                                             AND f.role IN {SKIP_ROLES})))
             ORDER BY c.due IS NULL, c.due, c.received DESC"
        ))?;
        let bills = st
            .query_map(params![iso(today - OVERDUE_DAYS), iso(today + LATER_DAYS), now - WEEK_DAYS * 86_400], bill_row)?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let week_end = iso(today + WEEK_DAYS);
        let mut radar = Radar::default();
        for b in bills {
            if b.due.as_deref().is_some_and(|d| d > week_end.as_str()) {
                radar.later_total += b.amount.unwrap_or(0);
                radar.later.push(b);
            } else {
                radar.week_total += b.amount.unwrap_or(0);
                radar.week.push(b);
            }
        }
        Ok(radar)
    }

    pub fn radar_get(&self, id: i64) -> Result<Option<Bill>> {
        Ok(self
            .conn
            .query_row(&format!("SELECT {BILL_COLS} FROM contas_detectadas c WHERE c.id = ?1"), params![id], bill_row)
            .optional()?)
    }

    /// Marca como paga, ignorada ou de volta em aberto (desfazer).
    pub fn radar_set_status(&self, id: i64, status: &str, now: i64) -> Result<()> {
        if !matches!(status, "aberta" | "paga" | "ignorada") {
            return Err(crate::Error::Invalid(format!("estado de conta inválido: {status}")));
        }
        self.conn.execute(
            "UPDATE contas_detectadas SET status = ?2, status_at = ?3 WHERE id = ?1",
            params![id, status, now],
        )?;
        Ok(())
    }

    /// Manda a conta ao RenanCash (pelo `sink`) e guarda a referência devolvida.
    pub fn radar_send_cash(&self, id: i64, sink: &dyn CashSink, now: i64) -> Result<CashSent> {
        let bill = self.radar_get(id)?.ok_or_else(|| crate::Error::Invalid("conta não encontrada".into()))?;
        let reference = sink.enviar(&CashBill::from_bill(&bill))?;
        self.conn.execute(
            "UPDATE contas_detectadas SET cash_ref = ?2, cash_at = ?3 WHERE id = ?1",
            params![id, reference, now],
        )?;
        Ok(CashSent { reference, simulated: sink.simulado() })
    }
}

/// O que achou e onde: ajuda a montar o `NewMessage.bills` nos testes.
#[cfg(test)]
pub(crate) fn found(code: &str, amount: i64, due: Option<Ymd>) -> Found {
    Found { kind: Kind::Boleto, code: code.into(), pix: None, amount: Some(amount), due, payee: None, bank: Some("341".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::folders::{Folder, Role};
    use crate::radar::date::days_from_civil;

    const NOW: i64 = 1_796_061_600; // 30/11/2026 15:00 em São Paulo

    fn ymd(y: i64, m: u32, d: u32) -> Option<Ymd> {
        Some(Ymd { y, m, d })
    }

    fn msg(uid: u32, mid: &str, bills: Vec<Found>) -> NewMessage {
        NewMessage {
            uid,
            message_id: mid.into(),
            from_name: "Cobrança Exemplo".into(),
            from_addr: "cobranca@exemplo.invalid".into(),
            subject: "Boleto".into(),
            date: NOW - 3600,
            body_text: "x".into(),
            bills,
            ..Default::default()
        }
    }

    fn store() -> Store {
        let mut s = Store::open_in_memory().unwrap();
        s.set_folders(
            "a",
            &[
                Folder { role: Role::Inbox, name: "INBOX".into() },
                Folder { role: Role::Junk, name: "Spam".into() },
                Folder { role: Role::Trash, name: "Lixeira".into() },
            ],
        )
        .unwrap();
        s
    }

    #[test]
    fn agora_e_30_de_novembro_em_sao_paulo() {
        assert_eq!(sp_day(NOW), days_from_civil(2026, 11, 30));
    }

    #[test]
    fn semana_depois_e_soma() {
        let mut s = store();
        s.insert_messages(
            "a",
            "INBOX",
            &[
                msg(1, "m1@x", vec![found("111", 128_490, ymd(2026, 12, 5))]),
                msg(2, "m2@x", vec![found("222", 9_990, ymd(2026, 11, 28))]), // vencida há 2 dias
                msg(3, "m3@x", vec![found("333", 50_000, ymd(2026, 12, 20))]), // depois
                msg(4, "m4@x", vec![found("444", 1_000, ymd(2026, 9, 1))]), // vencida há muito: fora
                msg(5, "m5@x", vec![found("555", 2_000, None)]), // sem vencimento, chegou agora
            ],
        )
        .unwrap();
        let r = s.radar_list(NOW).unwrap();
        let codes: Vec<&str> = r.week.iter().map(|b| b.code.as_str()).collect();
        assert_eq!(codes, ["222", "111", "555"]);
        assert_eq!(r.week_total, 128_490 + 9_990 + 2_000);
        assert_eq!((r.later.len(), r.later_total), (1, 50_000));
        assert_eq!(r.week[1].bank_name.as_deref(), Some("Itaú"));
        assert!(r.week.iter().all(|b| b.message.is_some()));
    }

    #[test]
    fn paga_nao_volta_quando_o_mesmo_boleto_chega_de_novo() {
        let mut s = store();
        s.insert_messages("a", "INBOX", &[msg(1, "m1@x", vec![found("111", 100, ymd(2026, 12, 1))])]).unwrap();
        let id = s.radar_list(NOW).unwrap().week[0].id;
        s.radar_set_status(id, "paga", NOW).unwrap();
        // Lembrete com o mesmo boleto, outra mensagem.
        s.insert_messages("a", "INBOX", &[msg(2, "m2@x", vec![found("111", 100, ymd(2026, 12, 1))])]).unwrap();
        assert!(s.radar_list(NOW).unwrap().week.is_empty());
        // Desfazer devolve à lista.
        s.radar_set_status(id, "aberta", NOW).unwrap();
        assert_eq!(s.radar_list(NOW).unwrap().week.len(), 1);
        assert!(s.radar_set_status(id, "apagada", NOW).is_err());
    }

    #[test]
    fn spam_e_lixeira_nao_viram_conta() {
        let mut s = store();
        s.insert_messages("a", "Spam", &[msg(1, "g1@x", vec![found("666", 100, ymd(2026, 12, 1))])]).unwrap();
        s.insert_messages("a", "Lixeira", &[msg(2, "g2@x", vec![found("777", 100, ymd(2026, 12, 1))])]).unwrap();
        assert!(s.radar_list(NOW).unwrap().week.is_empty());
    }

    #[test]
    fn some_do_radar_quando_o_email_vai_para_o_spam() {
        let mut s = store();
        s.insert_messages("a", "INBOX", &[msg(1, "golpe@x", vec![found("888", 100, ymd(2026, 12, 1))])]).unwrap();
        assert_eq!(s.radar_list(NOW).unwrap().week.len(), 1);
        // Mover para o Spam = a cópia aparece lá e sai da Entrada.
        s.insert_messages("a", "Spam", &[msg(9, "golpe@x", vec![])]).unwrap();
        s.remove_uids("a", "INBOX", &[1]).unwrap();
        assert!(s.radar_list(NOW).unwrap().week.is_empty());
        // De volta para a Entrada: reaparece.
        s.insert_messages("a", "INBOX", &[msg(2, "golpe@x", vec![])]).unwrap();
        assert_eq!(s.radar_list(NOW).unwrap().week.len(), 1);
    }

    #[test]
    fn corpo_baixado_depois_tambem_detecta() {
        let mut s = store();
        let mut m = msg(1, "m1@x", vec![]);
        m.header_only = true;
        s.insert_messages("a", "INBOX", &[m.clone()]).unwrap();
        assert!(s.radar_list(NOW).unwrap().week.is_empty());
        m.bills = vec![found("111", 100, ymd(2026, 12, 2))];
        s.set_body("a", "INBOX", 1, &m).unwrap();
        assert_eq!(s.radar_list(NOW).unwrap().week.len(), 1);
    }

    #[test]
    fn varredura_unica_das_mensagens_antigas() {
        let mut s = store();
        let linha = crate::radar::boleto::tests::gerar_bancario("341", 1651, 128_490, "1090000012345678901234567");
        let mut m = msg(1, "m1@x", vec![]);
        m.body_text = format!("Seu boleto: {linha}");
        s.insert_messages("a", "INBOX", &[m]).unwrap();
        assert_eq!(s.radar_backfill(NOW).unwrap(), 1);
        let r = s.radar_list(NOW).unwrap();
        assert_eq!((r.week[0].amount, r.week[0].due.as_deref()), (Some(128_490), Some("2026-12-05")));
    }

    #[test]
    fn envio_ao_caixa_fica_registrado() {
        let mut s = store();
        s.insert_messages("a", "INBOX", &[msg(1, "m1@x", vec![found("111", 100, ymd(2026, 12, 1))])]).unwrap();
        let id = s.radar_list(NOW).unwrap().week[0].id;
        let sink = crate::radar::cash::SimulatedCash::default();
        let sent = s.radar_send_cash(id, &sink, NOW).unwrap();
        assert!(sent.simulated && sent.reference.starts_with("sim-"));
        assert_eq!(s.radar_list(NOW).unwrap().week[0].cash_ref, Some(sent.reference));
        assert_eq!(sink.enviadas.lock().unwrap()[0].valor_centavos, Some(100));
        assert!(s.radar_send_cash(999, &sink, NOW).is_err(), "conta inexistente");
    }
}
