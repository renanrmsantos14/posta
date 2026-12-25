---
name: verificar-ui-traducao
description: Verifica o "Traduzir" do leitor do RenanMail (tradução offline com bergamot-translator WASM e modelos do Firefox Translations) em modo mock, com o motor real no Chromium: detecção de idioma, pedido de download com tamanho, recusa, download corrompido/interrompido, progresso, HTML preservado, Ver original, sem rede, espanhol via inglês, troca de mensagem durante a tradução, Configurações › Tradução e tema escuro. Use ao mudar apps/client/src/translate/**, vite-bergamot.mjs, a ligação em ReaderPane.tsx/SettingsPage.tsx, as mensagens 1301/1302 do mock.ts ou a CSP do tauri.conf.json.
---

# Verificar tradução offline (mock + motor real)

1. Testes de divisão/remontagem do HTML e detecção: `pnpm --filter client test` (arquivo `src/translate/translate.test.mjs`, usa `linkedom`). Typecheck: `pnpm --filter client typecheck`.
2. Suba o mock (`pnpm dev`, porta 36480; na nuvem, o comando com `setsid` do CLAUDE.md). Confira que `/bergamot/bergamot-translator-worker.wasm` responde 200 com `application/wasm`.
3. Modelos locais (evita baixar ~26 MB a cada rodada): baixe uma vez para `<pasta>/<par>/<arquivo>.gz` os arquivos listados em `src/translate/route.ts` (`MODELS_BASE` + `path`, pares `en-pt` e `es-en`). Sem `MODELS`, o script deixa o download ir para a rede.
4. Rode (sai com 1 se algo falhar):
   `PLAYWRIGHT=/opt/node-tools/node_modules/playwright OUT=<pasta-dos-prints> MODELS=<pasta-dos-modelos> node .claude/skills/verificar-ui-traducao/verificar.mjs`
   Sem `MODELS` o download vem do bucket real e os casos "corrompido"/"interrompido" não acontecem: o script fica esperando o erro até estourar o tempo. Rode sempre com `MODELS`.
   Confere 29 itens, entre eles: português sem faixa; "Mensagem em inglês"; pedido "Baixar pacote inglês → português, 25,9 MB?"; "Agora não" sem nenhum pedido externo; download corrompido (hash) e interrompido com erro e sem pacote pela metade; progresso; corpo traduzido com link (mesmo href), negrito, itálico e tabela; "Ver original" e volta instantânea; Configurações lista o pacote; sem rede traduz (tempo frio impresso no fim, ~1,5–2 s na VM); espanhol pede só o es-en (26,2 MB) e mantém a citação "> "; trocar de mensagem durante a tradução não mistura textos; Remover apaga só o pacote escolhido; nenhum host externo além do bucket; console sem erros.
5. Olhe os prints: `traducao-antes.png`, `traducao-download.png`, `traducao-depois.png`, `traducao-espanhol.png`, `traducao-config.png`, `traducao-escuro.png`, `traducao-celular.png` (390 px).
6. Regras: a tradução nunca altera a mensagem guardada nem a resposta/encaminhamento (só troca o HTML passado ao `HtmlBody`); a rede só é usada no "Baixar"; pacotes no IndexedDB `posta-translate` (dentro da pasta de dados do WebView); o motor e o WASM só carregam no primeiro "Traduzir" (`import("./lib")` e worker em `/bergamot/`).
7. No app, o download passa pelo comando Rust `translate_download` (`src-tauri/src/translate_dl.rs`), porque o bucket só libera CORS para `http://localhost`; no mock é `fetch`. O teste `so_modelos_do_bucket` cobre a validação do caminho (roda com `cargo test` no src-tauri, que precisa das bibliotecas do Tauri; na VM, compile o `fetch` num crate avulso com `ureq` 3.5.1).
8. Não verificável na VM: WebView2 (Windows), webkit2gtk (Linux, precisa de `'wasm-unsafe-eval'` na CSP) e Android WebView reais; CSP do Tauri valendo para o worker. Passos manuais: abrir uma mensagem em inglês no app instalado, Traduzir → Baixar → conferir tradução; desligar a rede e traduzir outra; Configurações › Tradução → Remover.
