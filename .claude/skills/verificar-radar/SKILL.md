---
name: verificar-radar
description: Verifica o radar de contas do Posta (boletos, faturas e Pix achados nos e-mails; faixa "A pagar esta semana" com copiar, pago, ignorar e RenanCash simulado). Use ao mudar crates/mail-core/src/radar/, o `parse` de imap_sync.rs, store.rs (migrate, remove_account), os comandos radar_* de src-tauri/src/lib.rs, BillsRadar.tsx, radar.ts, mock.ts (radar) ou os estilos .radar/.bill.
---

# Verificar radar de contas

Só dados fictícios: linhas digitáveis geradas com DV válido (`boleto::tests::gerar_bancario`, `gerar_convenio`) e Pix com CRC (`pix::tests::gerar`). Nunca use e-mails reais nem `accounts.json`. Nada vai ao Worker real do RenanCash: só existe `SimulatedCash`.

1. Núcleo: `cargo test -q -p mail-core --lib radar` (unitários: DVs mod10/mod11 de 47 e 48 dígitos, fator de vencimento com o ciclo novo de 22/02/2025, Pix EMV com CRC16, datas e valores em pt-BR, PDFs reais de `tests/fixtures/radar/` (Chromium e LibreOffice) e CMap malicioso, `merge` de Pix do corpo com boleto híbrido do anexo, `contas_detectadas` (pago/ignorado não volta, Spam/Lixeira/Enviados não viram conta, some quando o e-mail vai para o Spam e volta com ele), `radar_backfill` da migração, `radar_send_cash` com o sink simulado, e `codigos_ficticios_do_mock_sao_validos`). Depois `cargo test -q -p mail-core` inteiro: a migração roda o backfill e o teste de 30 mil mensagens mede o tempo.
2. Cliente: `pnpm --filter client test` (`radar.test.mjs`: reais, hoje em São Paulo, vencimento relativo, linha pontuada, texto da faixa) e `pnpm -C apps/client exec tsc -b`.
3. Comandos Tauri: `cargo check -p posta` em `apps/client/src-tauri` (sem libdbus no host, use o Docker de `verificar-mail-core` passo 3) e depois `git checkout -- apps/client/src-tauri/gen/schemas`.
4. UI no mock: suba `pnpm --filter client exec vite --port 36480 --strictPort` (worktree sem dependências: skill `print-ui`). Com playwright-core em 1280x800, na Entrada:
   - a faixa fechada mostra "A pagar esta semana: 3 contas" e "R$ 1.284,90" à direita, mais o selo "1 vencida";
   - abrir a faixa: 3 contas na semana ("Venceu ontem", "Vence hoje" etc.), o código pontuado e a nota "Confira o beneficiário…";
   - "Copiar código" põe só os dígitos no clipboard (`navigator.clipboard.readText()` com a permissão `clipboard-read`);
   - "Pago" leva a faixa para "2 contas · R$ 1.098,50", e o "Desfazer" do toast volta para 3 contas;
   - "Para o RenanCash" mostra o toast "(simulado: nada foi gravado lá)" e o selo "No RenanCash · simulado";
   - "Ignorar" tira a conta; "Depois · 1 · R$ …" abre a lista seguinte; "E-mail" abre a mensagem de origem no leitor;
   - em 390x844 a faixa e os botões quebram linha sem rolagem lateral;
   - o console fica sem erros novos (os 403 do placehold.co já existem no mock).
5. Passou quando: os testes estão verdes, o check termina sem `error` e os prints do passo 4 batem com os estados acima.

Não automatizado: Tauri real com conta IMAP, Android, PDFs de bancos reais, PDF escaneado (sem OCR) e o adaptador real do RenanCash (ainda não existe).
