---
name: verificar-desempenho
description: Verifica o desempenho do backend do RenanMail (store SQLite, sync IMAP incremental, sessão persistente do Hub). Use ao mudar crates/mail-core (store.rs, imap_sync.rs, session.rs, outbox.rs) ou os comandos de lista/sync em apps/client/src-tauri/src/lib.rs.
---

# Verificar desempenho (backend)

1. Corretude primeiro: `cargo test -q -p mail-core` (store: fios incrementais x recálculo, paginação por cursor, plano de índice, migração de banco grande do master, delta; `imap_fake`: QRESYNC/VANISHED, reconexão, UIDVALIDITY, concorrência no Hub, corpo sob demanda offline, fila offline pela sessão do Hub).
2. Bench local (sem rede): `PERF_LOCAL=50000 cargo test --release -p mail-core --test perf_bench -- --nocapture bench_local`. Use `CARGO_TARGET_DIR` fora do repo se o disco estiver apertado.
3. Bench completo com servidor (opcional): `scripts/test-imap.sh` sobe o GreenMail; depois `PERF_N=50000 cargo test --release -p mail-core --test perf_bench -- --nocapture`. `PERF_FAKE` exige servidor na porta 3145.
4. Se mexeu em `apps/client/src-tauri`: cargo check do crate `posta` no Docker (ver `verificar-mail-core`, passo 3) e `git checkout -- apps/client/src-tauri/gen/schemas`.
5. Metas (50 mil mensagens, build release):
   - inserção de 50k: < 10 s (hoje ~6 a 8 s; FTS com `prefix=2`, automerge 16, checkpoint no fim da sync);
   - primeira página da lista: < 1 ms;
   - `unread_counts`: < 5 ms;
   - busca: < 40 ms;
   - `suggest_contacts`: ~0,1 ms;
   - IDLE até o banco: < 1 s;
   - reabrir banco migrado: < 500 ms.
6. Passou quando: testes verdes, nenhuma meta estourada em mais de ~20% (o bench varia entre execuções; repita antes de concluir regressão) e o cargo check termina com `Finished`.
7. Pré-busca e `SELECT` lembrado: `cargo test -p mail-core --test imap_fake pre_busca` e `... caixa_real` (some `--ignore-rust-version` se o rustc for anterior ao que o mail-parser pede). `caixa_real::*` conta comandos: aberturas seguidas na mesma pasta = 1 `SELECT`; trocar de pasta, sync ou queda mandam outro; conversa = 1 `UID FETCH` por pasta, em lotes de 10. `pre_busca::*` prova janelas (Entrada 200, demais 100), foco, mensagem nova na frente, sessão solta entre lotes e `UIDVALIDITY`. Consultas sem ler o corpo: `store::tests::consultas_da_pre_busca_nao_leem_o_corpo`.
8. No app de verdade (conta real, na máquina do Renan): depois de sincronizar, espere a rodada, desligue a rede e abra e-mails ainda não abertos da Entrada, Enviados e de uma pasta visitada: abrem sem erro. No `posta.log`, `pré-busca de <conta>: ...` é falha da rodada e `open_message lento: ... baixou corpo=true` é corpo que não veio antes. O `SELECT` lembrado não aparece no log: a prova dele são os testes.
9. Corpo leve (abrir e pré-buscar sem baixar anexo): `cargo test -p mail-core --test imap_fake corpo_leve -- --nocapture` imprime os bytes "inteira | leve" de cada fixture. Metas: anexo de 10 MB abre com < 5% dos bytes (hoje ~330 bytes); pré-busca não baixa anexo; lote de 10 = 1 `UID FETCH` só de pequenas, 2 com grandes do mesmo formato, 3 misturado, 11 no pior caso (dez formatos). No app, com conta real: abra um e-mail com anexo grande ainda não baixado. Mensagem grande que caiu para a inteira deixa no `posta.log` `corpo inteiro (conta X, pasta Y, UID N): <motivo>` (sem a linha, foi pelo caminho leve); `open_message lento: ... baixou corpo=true` indica que a abertura demorou.

## Ordenar por

`cargo test -p mail-core custo_de_uma_pagina -- --nocapture` mede uma página de 100 em 30 mil mensagens por remetente, assunto e tamanho (sem índice, chave calculada na consulta: ~120 ms em debug) contra a ordem padrão no índice `messages_by_top` (~2 ms, tem de ficar abaixo de 50 ms). O teste `primeira_pagina_usa_o_indice_de_ordem_sem_ordenar` continua valendo: o caminho padrão não pode perder o índice. O tamanho das mensagens antigas é completado a 500 por sync (`fill_sizes` em imap_sync.rs, `messages_nosize` parcial).
