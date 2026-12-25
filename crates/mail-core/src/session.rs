//! Sessões IMAP persistentes: uma conexão autenticada por conta e finalidade, reaproveitada entre operações.
//!
//! Abrir conexão (TCP, TLS, login, CAPABILITY, ENABLE) custa centenas de milissegundos. Em vez de pagar isso
//! a cada sync, marcação ou busca de corpo, o `Hub` guarda a sessão e só reconecta quando ela cai.

use crate::imap_sync::{connect, idle_until, IdleEnd, ImapAccount, ImapSession};
use crate::{utf7, Error, Result};
use imap::types::Mailbox;
use std::collections::HashMap;
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

/// Conexão autenticada e o que o servidor anunciou nela.
pub struct Live {
    pub(crate) s: ImapSession,
    /// O servidor anuncia IDLE.
    pub idle: bool,
    /// CONDSTORE ativo nesta conexão (HIGHESTMODSEQ no SELECT e `CHANGEDSINCE` no FETCH).
    pub condstore: bool,
    /// QRESYNC ativo: o servidor informa também as exclusões (`VANISHED`).
    pub qresync: bool,
    /// MOVE (RFC 6851) anunciado.
    pub(crate) has_move: bool,
    /// UIDPLUS anunciado (EXPUNGE só dos UIDs pedidos).
    pub(crate) uidplus: bool,
    /// Pasta que está selecionada nesta conexão e a `UIDVALIDITY` vista no `SELECT`, para leitura não repeti-lo.
    /// Só `select` a preenche; some junto com a sessão (reconexão).
    selected: Option<(String, u32)>,
}

impl Live {
    /// Conecta, autentica e liga CONDSTORE/QRESYNC quando o servidor anuncia.
    pub fn open(acc: &ImapAccount) -> Result<Live> {
        let mut s = connect(acc)?;
        let caps = s.capabilities()?;
        let (idle, can_enable) = (caps.has_str("IDLE"), caps.has_str("ENABLE"));
        let (qresync, condstore) = (caps.has_str("QRESYNC"), caps.has_str("CONDSTORE"));
        let (mut cond_on, mut q_on) = (false, false);
        if can_enable && (qresync || condstore) {
            let cmd = if qresync { "ENABLE QRESYNC" } else { "ENABLE CONDSTORE" };
            // Se o servidor recusar, a sync segue sem a extensão.
            if s.run_command_and_check_ok(cmd).is_ok() {
                cond_on = true;
                q_on = qresync;
            }
        }
        let (has_move, uidplus) = (caps.has_str("MOVE"), caps.has_str("UIDPLUS"));
        drop(caps);
        Ok(Live { s, idle, condstore: cond_on, qresync: q_on, has_move, uidplus, selected: None })
    }

    /// `SELECT` na pasta. Todo `SELECT` de uma `Live` passa por aqui, para a memória não mentir.
    /// Quem precisa do estado novo da pasta (sync, IDLE) ou vai alterá-la chama este, que sempre vai ao servidor.
    pub(crate) fn select(&mut self, mailbox: &str) -> Result<Mailbox> {
        // `SELECT` recusado deixa a sessão sem pasta selecionada (RFC 3501, 6.3.1): esquece antes de mandar.
        self.selected = None;
        let sel = self.s.select(utf7::encode(mailbox))?;
        self.selected = Some((mailbox.to_string(), sel.uid_validity.unwrap_or(0)));
        Ok(sel)
    }

    /// Lê da pasta sem repetir o `SELECT` quando ela já está selecionada. `read` devolve o valor e se veio tudo o
    /// que pediu. Com a pasta lembrada, faltando algo (ou se o servidor recusar o comando), refaz o `SELECT` uma
    /// vez e chama `read` de novo antes de concluir que a mensagem não existe. Só para leitura: `read` pode rodar
    /// duas vezes.
    ///
    /// `validity` é a `UIDVALIDITY` que o banco conhece para a pasta. Diferente da vista no `SELECT` lembrado, a
    /// pasta foi recriada e os UIDs recomeçaram: seleciona de novo antes de ler, e se o `SELECT` confirmar a diferença
    /// (o banco ainda não sincronizou a pasta) nada é lido, para não trocar uma mensagem por outra.
    pub(crate) fn read_in<T>(
        &mut self,
        mailbox: &str,
        validity: Option<u32>,
        mut read: impl FnMut(&mut ImapSession) -> Result<(T, bool)>,
    ) -> Result<T> {
        let reused = self.selected.as_ref().is_some_and(|(name, seen)| name == mailbox && validity.is_none_or(|v| v == *seen));
        if !reused {
            self.select_same(mailbox, validity)?;
        }
        // Avisos acumulados (EXISTS, FLAGS) não interessam à leitura: não deixa a fila crescer na sessão longa.
        self.s.take_all_unsolicited().for_each(drop);
        match read(&mut self.s) {
            Ok((v, complete)) if complete || !reused => Ok(v),
            Err(e) if !reused || e.is_network() => Err(e),
            _ => {
                self.select_same(mailbox, validity)?;
                Ok(read(&mut self.s)?.0)
            }
        }
    }

    /// `select` que recusa a pasta recriada desde a última sync (`UIDVALIDITY` diferente da do banco).
    fn select_same(&mut self, mailbox: &str, validity: Option<u32>) -> Result<()> {
        let seen = self.select(mailbox)?.uid_validity.unwrap_or(0);
        if validity.is_some_and(|v| v != seen) {
            return Err(Error::Invalid(format!("a pasta {mailbox} foi recriada no servidor; sincronize-a de novo")));
        }
        Ok(())
    }

    /// Esquece a pasta lembrada: a próxima leitura manda `SELECT` e vê o estado atual.
    pub(crate) fn forget_selected(&mut self) {
        self.selected = None;
    }

    pub fn logout(mut self) {
        self.s.logout().ok();
    }

    /// Conexão avulsa: abre, roda `f` e encerra. Para chamadores sem `Hub` (testes, ferramentas).
    pub fn once<T>(acc: &ImapAccount, f: impl FnOnce(&mut Live) -> Result<T>) -> Result<T> {
        let mut live = Live::open(acc)?;
        let r = f(&mut live);
        live.logout();
        r
    }
}

/// Para que serve a conexão. IDLE ocupa a sua por inteiro, então não divide com as operações.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Kind {
    /// Sync, marcações, fila offline, pré-busca.
    Cmd,
    /// Leitura sob demanda (corpo, anexo, destinatário): sessão própria para abrir um email não esperar um sync
    /// longo, que segura a `Cmd`.
    Read,
    /// Espera de novidades (IDLE) e sync disparada por ela.
    Idle,
}

#[derive(Default)]
struct SlotState {
    live: Mutex<Option<Live>>,
    /// Quantas operações esperam a trava. O `Mutex` não faz fila: sem isto, quem trabalha em lotes (pré-busca,
    /// corpos de um fio) solta e pega de novo antes de a outra operação acordar.
    waiting: Mutex<usize>,
    /// Avisa quem trabalha em lotes quando a fila esvazia.
    no_waiters: Condvar,
}

type Slot = Arc<SlotState>;

/// Sessões por (conta, finalidade). Barato de clonar por referência (`Arc` no estado do app).
#[derive(Default)]
pub struct Hub {
    slots: Mutex<HashMap<(String, Kind), Slot>>,
    /// Geração por conta: `drop_account` incrementa, e o IDLE em curso percebe e encerra.
    gens: Mutex<HashMap<String, u64>>,
}

const KINDS: [Kind; 3] = [Kind::Cmd, Kind::Read, Kind::Idle];

/// Espera antes de recomeçar a tentativa `n` (0 = a conexão guardada pode só ter caído: tenta já).
fn backoff(n: usize) -> Duration {
    Duration::from_millis([0, 300, 1000][n.min(2)])
}

impl Hub {
    pub fn new() -> Self {
        Self::default()
    }

    fn slot(&self, id: &str, kind: Kind) -> Slot {
        self.slots.lock().unwrap_or_else(|p| p.into_inner()).entry((id.to_string(), kind)).or_default().clone()
    }

    /// Roda `f` na sessão da conta, abrindo-a se preciso. Se a conexão cair no meio (ou já estiver morta),
    /// descarta, reconecta com espera crescente e repete `f` (até 3 tentativas). Erro que não é de rede
    /// (NO/BAD, banco) volta direto e mantém a sessão.
    pub fn with<T>(&self, acc: &ImapAccount, kind: Kind, mut f: impl FnMut(&mut Live) -> Result<T>) -> Result<T> {
        let slot = self.slot(&acc.id, kind);
        *slot.waiting.lock().unwrap_or_else(|p| p.into_inner()) += 1;
        let mut guard = slot.live.lock().unwrap_or_else(|p| p.into_inner());
        {
            let mut waiting = slot.waiting.lock().unwrap_or_else(|p| p.into_inner());
            *waiting -= 1;
            if *waiting == 0 {
                slot.no_waiters.notify_all();
            }
        }
        let mut last: Option<Error> = None;
        for attempt in 0..3 {
            if attempt > 0 {
                std::thread::sleep(backoff(attempt - 1));
            }
            if guard.is_none() {
                match Live::open(acc) {
                    Ok(l) => *guard = Some(l),
                    Err(e) if e.is_network() => {
                        last = Some(e);
                        continue;
                    }
                    Err(e) => return Err(e),
                }
            }
            let live = guard.as_mut().expect("sessão aberta acima");
            match f(live) {
                Ok(v) => return Ok(v),
                Err(e) if e.is_network() => {
                    *guard = None;
                    last = Some(e);
                }
                Err(e) => {
                    // Erro de protocolo (NO/BAD, resposta ilegível): a sessão fica, mas não se confia na seleção.
                    live.forget_selected();
                    return Err(e);
                }
            }
        }
        Err(last.unwrap_or_else(|| Error::Invalid("sem conexão com o servidor".into())))
    }

    /// `with` para trabalho em lotes, um lote por chamada: antes de pegar a sessão, deixa entrar quem já está na
    /// fila dela. A espera só existe aqui, colada ao `with`, para ninguém chamá-la segurando a própria sessão.
    pub(crate) fn with_turn<T>(&self, acc: &ImapAccount, kind: Kind, f: impl FnMut(&mut Live) -> Result<T>) -> Result<T> {
        let slot = self.slot(&acc.id, kind);
        let mut waiting = slot.waiting.lock().unwrap_or_else(|p| p.into_inner());
        while *waiting > 0 {
            waiting = slot.no_waiters.wait(waiting).unwrap_or_else(|p| p.into_inner());
        }
        drop(waiting);
        self.with(acc, kind, f)
    }

    fn generation(&self, id: &str) -> u64 {
        self.gens.lock().unwrap_or_else(|p| p.into_inner()).get(id).copied().unwrap_or(0)
    }

    /// Esquece as sessões da conta (senha trocada, conta removida): a próxima operação reconecta.
    /// Sessões livres fecham na hora; um IDLE em curso percebe em até `imap_sync::IDLE_SLICE` e fecha a sua.
    pub fn drop_account(&self, id: &str) {
        *self.gens.lock().unwrap_or_else(|p| p.into_inner()).entry(id.to_string()).or_default() += 1;
        let slots: Vec<Slot> = {
            let map = self.slots.lock().unwrap_or_else(|p| p.into_inner());
            KINDS.iter().filter_map(|k| map.get(&(id.to_string(), *k)).cloned()).collect()
        };
        for s in slots {
            // Sessão em uso (IDLE esperando): não trava aqui; o IDLE confere a geração e se encerra.
            if let Ok(mut g) = s.live.try_lock() {
                if let Some(live) = g.take() {
                    live.logout();
                }
            }
        }
    }

    /// IDLE na sessão `Idle` da conta, encerrável por `drop_account`: devolve `IdleEnd::Cancelled` e fecha a conexão.
    pub fn idle(&self, acc: &ImapAccount, mailbox: &str, timeout: Duration) -> Result<IdleEnd> {
        let gen = self.generation(&acc.id);
        let cancelled = || self.generation(&acc.id) != gen;
        let end = self.with(acc, Kind::Idle, |live| idle_until(live, mailbox, timeout, &cancelled))?;
        if end == IdleEnd::Cancelled {
            if let Some(live) = self.slot(&acc.id, Kind::Idle).live.lock().unwrap_or_else(|p| p.into_inner()).take() {
                live.logout();
            }
        }
        Ok(end)
    }

    /// Há sessão aberta para a conta e finalidade? (Para testes e diagnóstico.)
    pub fn is_open(&self, id: &str, kind: Kind) -> bool {
        self.slot(id, kind).live.lock().unwrap_or_else(|p| p.into_inner()).is_some()
    }
}
