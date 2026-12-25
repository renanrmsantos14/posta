//! Lado do app das regras novas: baixar o corpo só quando alguma regra o usa e encaminhar mensagem nova.
//! A decisão (condições, antilaço, montagem do encaminhamento) mora em `mail_core::{rules, forward}` e tem testes lá.

use mail_core::forward::{self, MAX_AGE_SECS, MAX_PER_RUN};
use mail_core::rules::Candidate;
use mail_core::{imap_sync, send, ImapAccount, Kind, Role, Store};

use super::{err, now_ts, setting_of, AppState, Lock};

/// Quantos corpos faltantes baixamos por sync para uma regra de corpo (o resto fica sem casar até alguém abrir a mensagem).
const MAX_BODY_DOWNLOADS: usize = 50;

/// Baixa o corpo das mensagens novas que só têm a prévia. Falha de rede não impede o sync: a mensagem só não casa.
/// Devolve quantos corpos baixou.
pub(crate) fn load_missing_bodies(st: &AppState, store: &mut Store, acc: &ImapAccount, cands: &[Candidate]) -> usize {
    let mut done = 0;
    for c in cands.iter().filter(|c| !c.body_loaded).take(MAX_BODY_DOWNLOADS) {
        match imap_sync::load_body(&st.hub, acc, store, c.id) {
            Ok(true) => done += 1,
            Ok(false) => {}
            Err(e) => {
                eprintln!("regra de corpo: não baixei o corpo de {} em {}: {e}", c.id, acc.id);
                break;
            }
        }
    }
    done
}

/// Endereços da própria conta: o login e os aliases cadastrados (um por linha).
fn own_addresses(st: &AppState, acc: &ImapAccount) -> Vec<String> {
    let aliases = setting_of(st, &format!("aliases:{}", acc.id)).unwrap_or_default();
    std::iter::once(acc.username.clone()).chain(aliases.lines().map(str::to_string)).filter(|l| !l.trim().is_empty()).collect()
}

/// Encaminha as mensagens novas `wanted` (id → destinos) pela fila de envio. Chame ANTES de mover ou arquivar
/// (o UID só vale na Entrada). Cada mensagem sai no máximo uma vez por destino; falha de envio vai para a Caixa de saída.
/// Devolve quantos encaminhamentos saíram ou entraram na fila.
pub(crate) fn forward_new(st: &AppState, acc: &ImapAccount, cands: &[Candidate], wanted: &[(i64, Vec<String>)]) -> usize {
    let own = own_addresses(st, acc);
    let now = now_ts();
    let mailbox = st.store.lk().folder_name(&acc.id, Role::Inbox).ok().flatten().unwrap_or_else(|| "INBOX".to_string());
    let mut count = 0;
    for (id, targets) in wanted {
        let Some(c) = cands.iter().find(|c| c.id == *id) else { continue };
        // Conta recém-adicionada traz o histórico como "novo": só encaminha o que chegou há pouco.
        if now - c.date > MAX_AGE_SECS {
            continue;
        }
        let key = match st.store.lk().reply_ref(c.id).ok().flatten() {
            Some(r) if !r.message_id.is_empty() => r.message_id,
            _ => format!("uid:{}", c.uid),
        };
        let pending: Vec<&String> = targets.iter().filter(|t| !st.store.lk().forward_done(&acc.id, &key, t).unwrap_or(true)).collect();
        if pending.is_empty() {
            continue;
        }
        let raw = match st.hub.with(acc, Kind::Cmd, |l| imap_sync::fetch_raw_on(l, &mailbox, None, c.uid)) {
            Ok(Some(raw)) => raw,
            Ok(None) => continue,
            Err(e) => {
                eprintln!("encaminhar: não consegui ler a mensagem {} de {}: {e}", c.id, acc.id);
                continue;
            }
        };
        for target in pending {
            if count >= MAX_PER_RUN {
                eprintln!("encaminhar: limite de {MAX_PER_RUN} por sincronização; o resto não foi encaminhado");
                return count;
            }
            if let Some(why) = forward::blocked(&raw, &c.from_addr, &own, target) {
                eprintln!("encaminhar: mensagem {} de {} para {target} não foi encaminhada: {}", c.id, acc.id, why.why());
                continue;
            }
            let out = forward::build(&raw, target);
            // Marca antes de enviar: se o envio falhar vai para a Caixa de saída (com erro visível), nunca sai duas vezes.
            if st.store.lk().mark_forwarded(&acc.id, &key, target, now).is_err() {
                continue;
            }
            match send::send_forward(acc, &out, None) {
                Ok(_) => count += 1,
                Err(e) => match st.store.lk().enqueue_forward(&acc.id, &out).map_err(err) {
                    Ok(_) => {
                        eprintln!("encaminhar: envio para {target} falhou ({e}); ficou na Caixa de saída");
                        count += 1;
                    }
                    Err(q) => eprintln!("encaminhar: envio para {target} falhou ({e}) e não entrou na fila: {q}"),
                },
            }
        }
    }
    count
}
