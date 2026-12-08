---
name: verificar-ui-desempenho
description: Mede a velocidade da interface do RenanMail (abertura, abrir e-mail, trocar de pasta, busca, Configurações, Escrever, rolagem com 50 mil) no build de produção em modo mock, com a CPU desacelerada. Use ao mudar boot.ts, lazy.tsx, main.tsx, vite.config.ts, MessageList.tsx, useMessageList.ts, dates.ts ou os caminhos de openFolder/select/refreshCounts em App.tsx, e sempre que a mudança prometer ganho de velocidade na tela.
---

# Verificar desempenho da interface (mock)

1. `free -m` (precisa de ~4 GB livres) e `pnpm -C apps/client exec tsc -b`.
2. Build de produção: `pnpm -C apps/client exec vite build --outDir <pasta-fora-do-repo>/dist`. O build não pode avisar `formato inesperado` (plugin `phosphor-weights`: o pacote de ícones mudou de formato e os pesos deixaram de ser cortados).
3. Meça: `node scripts/ui-bench.mjs <pasta>/dist 9 4` (9 execuções, CPU 4x mais lenta; sai a mediana em JSON). Para comparar, gere o build da `master` em outra pasta e rode o mesmo comando; só vale comparação feita na mesma máquina, uma logo depois da outra.
4. Referência (07/12/2026, notebook de desenvolvimento, CPU 4x; antes → depois do PR de velocidade):
   - abertura até a 1ª linha pintada: 562 → 472 ms;
   - JS inicial: 750 → 549 kB (o app instalado não carrega o `mock`, ~45 kB a menos);
   - abrir e-mail: 76 → 52 ms; trocar de pasta: 59 → 44 ms;
   - busca por tecla: 41 → 40 ms; Configurações: 37 → 37 ms; Escrever: 42 → 43 ms;
   - rolagem com 50 mil: quadro médio 33 → 32 ms (a medida anda de 16,7 em 16,7 ms: só muda de degrau cortando o trabalho por quadro pela metade).
5. No `index.html` do build: três `<link rel="preload" as="font">` (Geist, Geist Mono, Newsreader). Em `assets/`: `Composer`, `SettingsPage`, `AccountDialog`, `CardTriage` e `mock` em arquivos próprios, fora do `index-*.js`.
6. O script também confere o painel de leitura desligado (`pane: "off"`): o clique numa linha abre a mensagem ocupando a janela. Falhou: a seleção e a tela cheia deixaram de entrar no mesmo desenho (`select(id, keyboard, alone)` em `App.tsx`).
7. Passou quando: nenhuma medida piora mais de ~10% contra a `master` medida na mesma sessão (as de ~40 ms variam ±2 ms entre execuções), o script termina sem erro e as telas não mudaram de aparência (compare prints de abertura, e-mail aberto, pasta trocada, Escrever, Configurações e busca).
8. Não coberto aqui: o app Tauri real (IPC, WebKit no Linux, WebView2 no Windows, Android). A leitura da senha fora do caminho de `open_message` só é validada pela compilação no CI; diga "não verificado no app instalado".
