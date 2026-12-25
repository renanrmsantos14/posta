---
name: verificar-ui-conversas
description: Verifica conversas agrupadas (fio) e a caixa unificada "Todas as caixas" do RenanMail em modo mock (navegador, sem Tauri). Use ao mudar threads.rs, store.rs (thread_id, thread), imap_sync.rs (refs), mock.ts, App.tsx (rows, thread, view "all"), a opção "Agrupar por conversa" em SettingsPage.tsx, ou as bolhas "Só o texto novo" (Bubbles.tsx, bubbles.ts, Attachments.tsx, ReaderPane.tsx, "Ver original" no App.tsx, mock-cotacao.json, quotes.rs).
---

# Verificar conversas e caixa unificada (mock)

1. `cargo test -q -p mail-core` (testes de `threads::`, `conversa_*` e `banco_da_v5_*` em store) (inclui `quotes::` e `tests/quotes_corpus.rs`, que confere o `fresh` do `mock-cotacao.json`), `pnpm --filter client test` (`bubbles.test.mjs`: assinatura repetida, imagens novas, marcadores e links) e `pnpm --filter client build`. Mudou o texto da conversa de cotação: edite `scripts/mock-cotacao.py` e regere com `python3 -I scripts/mock-cotacao.py apps/client/src/mock-cotacao.json`.
2. Suba `npx vite --port <livre, diferente de 36480> --strictPort` em `apps/client`. O mock tem 2 contas e fios: Marina (4 mensagens, conta 1), Helena (3, conta 2), a cotação da Fernanda (8, conta 2) e a vistoria do Rafael (4, conta 1: foto, texto longo, anexos).
3. Com playwright-core (`/home/renan/.codex/worktrees/3b95/Auto-Prime-Interno/node_modules/.pnpm/playwright-core@1.63.0/node_modules/playwright-core`), 1280x800, confirme:
   - Caixa de entrada: uma linha "Planta e orçamento" com chip `.thread-n` = 4; abrir mostra `.thread-msg` com "4 mensagens" em `.thread-count` e as antigas recolhidas em linhas com fio (`.thread-fold`, sem caixa); clicar numa expande.
   - Estrela/arquivar/excluir no fio valem para todas as mensagens do fio (a linha fica com estrela).
   - "Todas as caixas" (só com 2+ contas): linhas das duas contas por data, cada uma com a conta em `.acct` (texto à direita do assunto na linha de 4 linhas, etiqueta antes do assunto na Média e na Compacta; no celular, ponto colorido depois do nome); Responder numa mensagem da conta 2 abre o Composer com essa conta.
   - Configurações > "Leitura e layout" > "Agrupar por conversa" = Não: `group` = "0" nas configurações e a caixa lista as mensagens soltas (3 linhas "Planta").
   - Bolhas: abrir a linha "Cotação: transfer" (conta 2) mostra o fio antigo e o botão "Só o texto novo" com `aria-pressed="false"`. Ligado: 8 `.bubble`, 4 com `data-mine` (à direita); as mensagens 1 e 7 (sem citação; a 7 é intercalada e aparece inteira) não têm "Ver citação"; "Ver citação" mostra o corpo inteiro e "Ver assinatura" a assinatura repetida da Fernanda; a última tem o chip do anexo. Desligar volta ao `.thread`; abrir outra conversa começa desligada. Em 390x844 as bolhas não rolam na horizontal.
   - Bolhas para todos os casos: abrir "Re: Vistoria do apartamento 52" (conta 1, fio 1200) e ligar "Só o texto novo": 4 bolhas. A 1ª tem só a foto (o logo repetido do Rafael e o marcador `[image: …]` não aparecem) e "Ver original"; a 2ª (minha, texto longo) tem "Ler tudo", que expande, link `<a>` clicável e "Mostrar menos"; a 3ª não repete a foto citada e tem 3 chips (`.chip.attachment`, ícone de imagem nos `.jpg`); a 4ª é só o anexo, sem "(sem texto)". Clicar na foto (`.bubble-img`) amplia (`aria-pressed="true"`). "Ver original" desliga as bolhas, abre `#msg-1201` com iframe e rola até ela. Texto curto não fica esmaecido (degradê só com `data-long`). Regras de imagem e links: `bubbles.test.mjs`.
   - Console sem erro (403 de fonte fora do `fs.allow` do vite não conta).
4. Prints: `/home/renan/.t3/userdata/attachments/posta-conversas.png` e `posta-unificada.png` (bolhas: `posta-bolhas-*.png`). Encerre o vite pelo PID de `ss -ltnp`.
5. Bolhas pedem os corpos de uma vez: no `App.tsx`, `api.loadBodies(pending)` roda uma vez antes do laço de `api.open` (no mock é vazio). Núcleo: `cargo test -p mail-core --test imap_fake corpos_do_fio` (1 consulta por pasta, nada marcado como lido). No app de verdade, ligar "Só o texto novo" num fio nunca aberto não deve gerar `open_message lento: ... baixou corpo=true` no `posta.log`.
6. Não validável sem app real: References/In-Reply-To de servidores IMAP reais, custo de `rebuild_threads` em contas muito grandes e o comando `thread_messages` no Tauri (src-tauri não compila neste host).

## Ordenar por com conversas agrupadas

Com "Agrupar por conversa" ligado, a linha da conversa é a primeira mensagem dela na ordem escolhida (a que o `rows` do App.tsx usa como `head`) e a conversa ocupa a posição dela. Confira em Remetente e Tamanho que o contador de mensagens do fio continua na linha e que "Todas as caixas" ordena as contas juntas (`ordenar.mjs` em `verificar-ui-lista-paginada`).
