---
name: verificar-ui-atualizacao
description: Verifica em modo mock o modal "Nova versão do RenanMail" (novidades agrupadas por versão, tamanho, fechar, progresso) e o agrupamento real dos commits por versão no GitHub. Use ao mudar UpdateDialog.tsx, updater.ts, os estilos .dialog.update/.update-* em styles.css ou o commit "Lança vX" do release.yml, o splash de atualização do Windows (public/splash.html, src-tauri/src/update_splash.rs) ou as imagens do instalador NSIS.
---

# Verificar o modal de atualização

1. `pnpm --filter client exec tsc --noEmit`.
2. Porta 36480 (mesma regra de verificar-ui-layout). `npx vite --port 36480 --strictPort` em `apps/client` e abra `/?update` (mock em `mockCheck`: duas versões com novidades) e `/?update=android` (sem novidades: a lista não aparece).
3. Com playwright-core (`/tmp/claude-1000/pw/node_modules/playwright-core`):
   - 1440x900: `.dialog.update` com 640 px de largura; um `h3` por versão (`v0.1.1`, `v0.1.0`), mais recente primeiro, cada uma com sua `ul`.
   - 390x844: `.dialog.update` cabe na tela e `document.documentElement.scrollWidth <= innerWidth`; `.update-notes` rola por dentro quando passa de `min(60dvh, 520px)`.
   - "Atualizar agora" mostra a barra e "Reiniciando…"; durante o download X/Esc/clique fora não fecham. "Depois", X, Esc e clique fora fecham.
   - Console sem erro nem aviso.
4. Dados reais (não passa pelo mock): `curl -s https://api.github.com/repos/renanrmsantos14/posta/compare/vA...vB` entre duas tags. `releasesUpTo` ignora commits com 2+ pais (merge de PR) e usa cada "Lança vX" como fim do grupo da versão X; confira que os assuntos listados batem com os grupos esperados. Sem rede ou 404 (versão de dev sem tag): a lista some e o botão de atualizar continua.
   A procura em si não usa a API: desktop lê o `latest.json`; Android usa `latest_apk` (`src-tauri/src/apk_update.rs`, teste `versao_do_endereco`: `cargo test` em `src-tauri`, o CI só compila), que segue `releases/latest`. Com `core` em `remaining` 0 no `curl -s https://api.github.com/rate_limit`, a versão nova tem que aparecer do mesmo jeito, só sem as novidades. Conferir no Android com uma versão anterior instalada.
   Quando procura (sem timer): ao abrir e ao voltar para o app (`visibilitychange` ou `focus`), no máximo a cada `RECHECK_AFTER_MS`. Prova com o relógio falso do Playwright (`page.clock`): abra `/`, troque a URL para `/?update` com `history.replaceState`, avance 10 min (nenhum aviso) e dispare `focus` depois de 15 min (o diálogo aparece).
5. Print de referência (sobrescreva): `/home/renan/.t3/userdata/attachments/posta-update-modal.png`. Encerre o vite.

## Splash de atualização (Windows) e instalador

6. Splash: abra `/splash.html` no mesmo vite, 480x300. Envelope desenha, bolinha surge e pulsa, barra corre embaixo; `prefers-reduced-motion: reduce` deixa tudo parado e visível. Console sem erro (a página não tem JS; CSP do app bloqueia script inline).
7. Fluxo em `update_splash.rs`: `updater.ts` faz `download()`, chama `update_splash_start` e depois `install()`; o comando (só Windows) copia o exe para `%TEMP%\RenanMail-atualizando.exe`, grava `%TEMP%\renanmail-update-splash.flag` e abre a cópia com `--update-splash`; a nova versão apaga a marca 2 s depois do `setup` (e limpa a cópia e o perfil do WebView); o splash fecha. Em 3 min sem a marca sumir, o splash abre o exe instalado (passado como 2º argumento) e fecha. Falha antes de o instalador abrir: `updater.ts` chama `update_splash_cancel`. `installMode` é `quiet`: sem a janela do NSIS por cima.
8. Instalador: o workflow `Windows` (PR que mexe em `src-tauri`, `public` ou `crates`) compila e gera o NSIS; baixe o artefato `RenanMail-setup` para ver o cabeçalho e a lateral (`src-tauri/windows/header.bmp`, `sidebar.bmp`, gerados por `apps/client/scripts/installer-images.py`).

Não coberto: download/instalação real do Tauri (só numa máquina Windows com uma versão publicada anterior), o splash rodando de fato e o APK no Android.
