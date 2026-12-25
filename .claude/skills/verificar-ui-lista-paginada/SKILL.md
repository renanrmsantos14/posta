---
name: verificar-ui-lista-paginada
description: Verifica a lista paginada por cursor e a atualização por delta do RenanMail em modo mock (navegador, sem Tauri). Use ao mudar useMessageList.ts, MessageList.tsx, mock.ts (listPage, summaries, arrive), api.ts (listPage, summaries, MailDelta), o listener de mail-delta em App.tsx ou os comandos list_messages_page/get_summaries.
---

# Verificar lista paginada e delta (mock)

1. `pnpm -C apps/client exec tsc --noEmit` e `pnpm -C apps/client build`.
2. Meça no build de produção (o dev do React distorce): `pnpm -C apps/client exec vite preview --port 36480 --strictPort`.
3. Com playwright-core (chromium) abra a página e rode `window.__mockMany(50000)`:
   - a primeira página aparece em menos de 300 ms; `window.__mockCalls` mostra `listPage` crescendo só ao rolar;
   - role `.list` até `#50000` (~20 s no mock): 0 long tasks, heap estável (dezenas de MB);
   - de volta ao topo, `window.__mockArrive(1)`: a mensagem entra no topo sem recarregar (`listPage` e `list` não aumentam; `summaries` +1).
   - a linha padrão tem 92 px (4 linhas: remetente e hora, assunto e conta, prévia em duas); o assunto fica em `.subject-text`, último filho de `.subject` (o voo do assunto e o `ordenar.mjs` leem dali). Depois de rolar, poucas dezenas de `.row` no DOM, sem buraco entre elas.
4. Delete na primeira linha e Ctrl+Z restauram a mesma linha; busca, abas Foco/Outros e cabeçalhos de data continuam funcionando.
5. Offline: `window.__mockOffline(true)`, busque `#18`, abra uma mensagem sem corpo: aparece `.reader-error` com "Sem conexão: o corpo desta mensagem ainda não foi baixado." e o botão "Tentar de novo"; volte online e clique: a mensagem abre.
6. axe-core: 0 Critical/Serious (a lista precisa ser focável mesmo com a linha de foco fora da janela). Console sem erros novos (o 404 de favicon já existia).
7. Encerre o vite pelo PID.

Limite: o mock não prova o evento `mail-delta` real do Tauri; isso depende do app nativo.

## Ordenar por (Data, Remetente, Assunto, Tamanho)

Ao mudar `listSort.ts`, `SortMenu.tsx`, `sort.rs`, o parâmetro `sort` de `list`/`listPage` (api.ts, mock.ts, lib.rs) ou o trecho de ordem do `useMessageList.ts`:

1. `cargo test -p mail-core sort` (cada ordem, paginação estável com duas contas, fixadas, tamanho 0) e `pnpm --filter client test`.
2. Com o dev no ar: `mkdir -p /tmp/ordenar-shots && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node .claude/skills/verificar-ui-lista-paginada/ordenar.mjs` roda os cenários (A→Z e inverter, maior primeiro com tamanho na linha, 3+ páginas por assunto sem repetir nem faltar, persistência após recarregar, chegada por `__mockArrive` fora da data, volta à Data com cabeçalhos, busca sem o controle) e imprime PASS/FAIL. Ele desliga Foco/Outros e conversas nas configurações do mock para comparar a lista inteira.
3. Olhe os PNGs em `/tmp/ordenar-shots`.
