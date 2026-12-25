---
name: verificar-ui-tipos-de-email
description: Verifica como o leitor do RenanMail abre cada tipo de e-mail (texto, newsletter, Outlook/Word, foto no corpo, convite, encaminhado, HTML longo, 100vh, tabela larga, transacional) com a galeria do corpus em modo mock, em claro, escuro e celular. Use ao mudar HtmlBody.tsx, emailTheme.ts, TextBody.tsx/plainText.ts, MessageExtras.tsx, invite.ts, ImageViewer.tsx, bubbleText.ts, as regras `.html-body`, o corpo da mensagem em ReaderPane.tsx, o parser (imap_sync.rs, attachments.rs) ou as fixtures de crates/mail-core/tests/fixtures/tipos.
---

# Verificar tipos de e-mail (mock)

1. `pnpm --filter client typecheck` e `pnpm --filter client test` (`emailTheme.test.mjs`: fundo próprio, VML do Word, alturas em `vh`).
2. `free -m` e suba o `pnpm dev` (porta 36480) como manda o `CLAUDE.md` (grupo próprio, parar pelo PGID).
3. Galeria: `node scripts/galeria-email.mjs` (o corpus vem do parser real, `cargo run -p mail-core --example corpus_json`). Opções: `--json <arquivo>` (sem Rust), `--out <pasta>` (padrão `.verificacao/galeria-email`, fora do git), `--so 07,18`, `--url`. Precisa de playwright-core e Chromium; na VM cloud acha sozinho em `/opt/node-tools` e `PLAYWRIGHT_BROWSERS_PATH`, senão `PLAYWRIGHT_CORE` e `CHROME`.
4. Saída: `prints/<nome>-<modo>.png` (`-fim.png` quando o leitor rola), `folhas/<modo>-N.png` e `medidas.json` (altura do iframe e do conteúdo, zoom, rolagem interna, clique ao corpo, erros de console). Olhe as folhas e compare com uma rodada feita antes da mudança (`--out` em outra pasta); as de referência antigas estão em `docs/features/todo-tipo-de-email/prints/antes-*.png`.
   No desktop o leitor ao lado da lista é uma coluna de até 720 px (`--read-gut` de margem; a 1280 px de janela sobram 584 px): nada pode passar da coluna nem criar rolagem lateral no `.reader`, e a 19 reduz por zoom.
5. O que conferir:
   - Todos: nenhum item com `erro`; `alturaIframe` acompanha `alturaConteudo`; `rolagemInternaV` e `paginaRolaNaLateral` falsos. Único erro de console esperado: a CSP barrando a imagem remota da 03.
   - Texto (01, 02): legível no celular, links e colunas conforme o item da spec.
   - Newsletter e transacional (03, 04, 20): cartão com as cores do e-mail (`noTema` falso), também no escuro; 20 mantém o fundo cinza e o cartão branco. A 03 no celular fica reduzida porque a imagem e a tabela interna dela têm largura fixa.
   - Respostas (05, 06, 21): sem cartão (`noTema` verdadeiro); no escuro, texto claro e logo visível. O HTML do convite (10) no escuro lê como texto normal, não cinza apagado.
   - Imagens (07, 08, 09, 22): foto no lugar, sem repetir como anexo.
   - Convite, encaminhado, extras e anexos (10 a 16, 23): sem tela vazia e sem chip `anexo-N`.
   - Alturas e larguras (17, 18, 19): 17 chega ao fim rolando só o leitor; 18 aparece (perto de 200 px no desktop) e não cresce com o tempo; 19 com `zoom` >= 0.5 e, no celular, `rolagemInternaH` verdadeiro.
6. À mão, se mexeu no leitor: botões de zoom com a 19 aberta, "Mostrar imagens" (a altura acompanha), trocar o tema com o e-mail aberto, tela cheia e impressão no tema escuro (texto preto). Toque na tela: use `Input.dispatchTouchEvent` do CDP (`synthesizeScrollGesture` não rola nada no headless).
7. Blocos do leitor (texto puro, `extras`, foto). Com playwright, injete mensagens do corpus em `window.__postaCorpus` (`addInitScript`, fuso `America/Sao_Paulo`) e confira em claro, escuro e 390 px:
   - 01/02: link chama `openLink` (URL do app não muda); "Mostrar citação" abre e fecha, Tab chega e Enter abre; mensagem só com citação aparece aberta e sem botão; colunas da 02 em `.text-cols` monoespaçado, com rolagem lateral só nele.
   - 07/08/09: nenhum chip da foto; `img[data-zoom]` (≥ 96 px) entra no Tab com foco visível; clique e Enter abrem `dialog.viewer`; Esc, botão e clique fora fecham e o foco volta à foto; "Salvar imagem" no diálogo e no menu de contexto grava os bytes certos (mock: `__postaSavedImage`) e o aviso aparece dentro do diálogo; com o diálogo aberto, Tab fica nos dois botões e Delete não apaga a mensagem.
   - 10/11: `.invite` com "12 JAN" e "10:00 às 11:00"; "Adicionar ao calendário" salva o anexo `invite.attachment`. Variantes: `tzid` de nome Windows (o conhecido, como `E. South America Standard Time`, vira hora local; o desconhecido fica com o nome ao lado), `all_day`, `method` CANCEL e REPLY (sem botão), sem `end`, título de 200 caracteres sem espaço.
   - 10 (Google): o e-mail do convite começa recolhido; o botão abre com clique e Enter e mostra Sim, Não e Talvez; impressão (`emulateMedia`) sai com ele aberto. Com `simple: false`, CANCEL ou assunto "Fwd:", o corpo fica à vista e sem botão.
   - 12/13: `.fwd` aberta com remetente, assunto, data (nenhuma quando 0) e corpo; 5 internas; HTML interno com imagem remota fica bloqueado até "Mostrar imagens".
   - 23: `.notice` com "Salvar anexo" e o `winmail.dat` na lista; também com texto no corpo.
   - "Só o texto novo" (bolhas): convite, aviso e interna aparecem.
   - Contraste AA do texto dos blocos em todos os temas; corpo de texto de 1 MB (uma linha só, e 16 mil links e citações) abre sem travar (referência em 24/12/2026, CPU 4x: 1,3 s e 1,7 s).
8. Paleta só se prova no build de produção (`pnpm --filter client build` + `vite preview`): o minificador encurta `#ffffff` para `#fff`. Tema claro e "Alto contraste escuro": e-mail sem fundo próprio sem cartão.
9. Pare o dev server.

Armadilhas: dois arquivos `.ts`/`.tsx` que só diferem na caixa (como `textBody.ts` e `TextBody.tsx`) passam no typecheck do Linux e quebram o build no Windows; as cores do tema no `pnpm dev` vêm com 6 dígitos e no build minificadas (passo 8). Link sem `.ics` no nome do anexo não ganha "Adicionar ao calendário" (o botão abre o arquivo). Meça velocidade com `verificar-ui-desempenho`, não com o `cliqueAoCorpoMs` daqui.

Não verificável na nuvem: app Tauri (WebView2/WebKit), Android, IMAP real e fluidez em aparelho.
