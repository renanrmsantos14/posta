---
name: verificar-ui-janelas
description: Verifica as janelas separadas do RenanMail (mensagem em janela própria e "Destacar" a escrita) em modo mock pelo navegador e lista o que só se prova no app desktop. Use ao mudar popout.ts, popout.css, usePopout.ts, src-tauri/src/windows.rs, capabilities/popout.json, o fechar da janela em lib.rs, o botão Destacar do Composer.tsx, o duplo clique/menu/Ctrl+Shift+O do App.tsx ou shortcuts.ts.
---

# Verificar janelas separadas

Como funciona: a janela nova é a mesma SPA com `?janela=mensagem&id=N` (rótulo `msg-N`) ou `?janela=escrita&rascunho=<id>` (rótulo `escrita-<id>`). Fora da principal o App não sincroniza, não reporta foco (notificações), não ouve a bandeja nem o clique em notificação. Envio de uma secundária vai para a principal (`janela-enviar`); mudanças avisam as outras (`janela-mudou`). No navegador o fallback é `window.open` + BroadcastChannel; o mock de cada janela é independente (mensagens criadas em tempo de execução, com `data-fresh`, não existem na janela nova).

1. `pnpm --filter client typecheck`.
2. Suba o dev (veja o CLAUDE.md: `setsid ... pnpm dev`, porta 36480) e rode `node scripts/ui-janelas.cjs <pasta>` com o Playwright da imagem (`NODE_PATH=$(npm root -g)`). Confere e imprime:
   - Menu de contexto de uma linha sem `data-fresh` › "Abrir em nova janela": abre `?janela=mensagem`, título = assunto, sem barra de busca, lista e trilho; print `janela-mensagem.png`.
   - Ctrl+R na janela da mensagem abre o Composer nela, sem o botão "Destacar"; Esc fecha o Composer e a janela continua.
   - Na principal, Ctrl+N, preencher Para/Assunto/corpo e clicar "Destacar em nova janela": a janela `?janela=escrita` abre com o mesmo conteúdo e o Composer some da principal; prints `janela-escrita.png`, `principal-depois-destacar.png`.
   - Console sem erros.
3. Acesso direto: `http://localhost:36480/?janela=mensagem&id=1` mostra só o leitor.
4. Rust: `cargo test -p posta windows::` (teste do rótulo) e o build do `windows.yml` no PR. Na VM sem webkit/rustc novo, fica para o CI.
5. Não verificável na nuvem (só no app instalado, Windows/Linux): duplo clique abre a janela; abrir a mesma mensagem foca a existente; enviar numa secundária fecha a janela e a lista da principal atualiza; fechar a principal para a bandeja deixa as secundárias abertas; com `closeToTray` desligado fechar a principal fecha todas (escrita grava o rascunho) e o processo termina; X da janela de escrita grava o rascunho; tema e densidade iguais; no Android a opção não aparece.
