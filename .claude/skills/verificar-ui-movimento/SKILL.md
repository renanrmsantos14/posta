---
name: verificar-ui-movimento
description: Verifica em modo mock as esperas com esqueleto (lista, leitor, Hoje, fio de sincronização) e o movimento do RenanMail (assunto que voa da linha até o título, marcação da pasta e de Foco/Outros que desliza, cascata da lista, Escrever que nasce do clique, tema que abre em círculo), com as regras de quando nada anima (teclado, "reduzir movimento"). Use ao mudar motion.ts, motion.css, Skeletons.tsx, o bloco "Esperas" ou qualquer `animation`/`transition`/`::before` de item ativo em styles.css, o estado `opening`/`preview` do ReaderPane.tsx, `loaded` em useMessageList.ts ou `intro`/`liftTitle` em App.tsx.
---

# Verificar esperas e movimento (mock)

Onde está: `motion.ts` (voo do título por FLIP em `liftTitle`/`landTitle`, marcação que desliza em `armGlide`, `composerIn`, `revealTheme`) e o que é só CSS no `styles.css` (cascata `row-in` com `data-intro`, entrada do conteúdo do leitor, pressão `:active`, bloco "Esperas" com `.skel*` e `.wire`). Decisões e medidas: `DESIGN.md` (seção Movimento) e `docs/features/movimento-e-esperas/`.

Regras que o script cobra:
- Só anima o que veio de um toque do ponteiro. Teclado (J, K, Enter, Ctrl+N) entra seco: `data-instant` no leitor, nenhum voo.
- "Reduzir movimento" no sistema desliga voo, deslize, cascata e círculo; fica só opacidade.
- Abrir e-mail, trocar de pasta ou aba e Escrever **não** usam View Transition. Só a troca de tema usa (uma por clique).
- Esqueleto só aparece se a espera passar de ~150 ms; com o mock rápido ele nunca chega a ser visto.
- Espera nunca é texto solto ("Carregando…", "Abrindo…") nem estado vazio falso ("Nada em Foco" durante a carga).
- A espera já tem a forma final: numa conversa os outros cartões do fio entram junto e o remetente não salta quando o corpo chega.

1. `pnpm -C apps/client exec tsc -b` e `pnpm -C apps/client test`.
2. Porta 36480: se ocupada, confira de quem é antes de encerrar. Suba `node_modules/.bin/vite --port 36480 --strictPort` em `apps/client`, em background (na nuvem, pela receita do CLAUDE.md, com o PGID guardado).
3. `PLAYWRIGHT=<pasta playwright-core> EXE=<chrome> OUT=<pasta de evidências> node .claude/skills/verificar-ui-movimento/verificar.mjs`. Tem de terminar com "tudo ok". Na VM cloud: `PLAYWRIGHT=/opt/node-tools/node_modules/playwright-core` e `EXE=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome`. `PORT=<porta>` aponta para outro servidor: rode também contra o build de produção (`vite build` e um servidor estático da pasta `dist`), que arranca mais rápido e já mostrou corrida que o dev escondia.
4. Olhe os PNG de `OUT`: `posta-espera-lista.png` (linhas-fantasma na altura da densidade, sem avatar), `posta-espera-email.png` (assunto e remetente reais, fio azul sob o cabeçalho, parágrafos-fantasma) e `posta-espera-hoje.png`.
5. Velocidade: rode a skill `verificar-ui-desempenho` contra a `master` na mesma sessão. Abrir e-mail e trocar de pasta não podem piorar mais de ~10% na mediana de várias rodadas intercaladas (uma rodada só varia até ~35% nesta medida).
6. Mexeu no voo ou na folha do celular: veja em câmera lenta (CDP `Animation.setPlaybackRate` em 0.1) se o título não pula quando o corpo chega no meio do voo (`?lento=100`) e se no celular ele pousa junto com a folha.
7. Tema: Configurações › Aparência, troque entre Claro, Escuro e dois temas extras; o círculo nasce do clique e as cores antigas não esmaecem dentro dele.
8. Encerre o vite ao terminar.

Armadilhas:
- View Transition no caminho quente dobra o tempo de abrir e-mail no `ui-bench` (medido em 24/12/2026: 86 → 199 ms), porque o navegador fotografa a tela antiga antes de mostrar a nova. Por isso o voo é FLIP numa cópia fixa (`.title-fly`) e a marcação é FLIP no `::before`.
- A marcação do item ativo é o `::before` do item, uma camada abaixo dos vizinhos (`z-index`): fundo novo em `.nav-item` ou na aba cobre a marcação em trânsito. Em Foco/Outros a marcação é a peça clara inteira do segmentado (no desktop e no celular), não mais um sublinhado.
- `data-intro` tem de sair ~700 ms depois da carga; se ficar, cada linha que a rolagem monta entra animada.
- O script não cobre dois casos já corrigidos, confira à mão se mexer no voo: com o painel de leitura desligado, clique direito numa linha não pode lançar o título (leitor sem caixa); clique duplo (tela cheia) cancela o voo em curso.
- Durante o círculo do tema a página capturada não recebe clique (ele cai em `<html>`; `pointer-events` no `::view-transition` não resolve). O `revealTheme` repassa esse clique ao elemento de baixo. Para testar isso use `page.mouse.click`/`touchscreen.tap` crus: o `locator.click()` do Playwright espera o alvo receber eventos e só clica depois de a transição acabar.
- Estado que dura um desenho só (o App ainda com o fio da mensagem anterior) não aparece em print nem em espera: o script usa um `MutationObserver`, que vê cada desenho do React.
- Linha do roteiro se acha pelo assunto, não pela posição: o mock entrega uma mensagem nova segundos depois da carga e os índices andam.
- `has(r, "row-in thread")` também casa com `row-in thread-bar`: para um elemento exato use `r.seen.includes(...)`.
- O amostrador do script só roda na página de cima: o corpo do e-mail é um iframe sem scripts.
- Não se prova aqui: fluidez em aparelho real, app Tauri instalado e Android (WebView). Diga "não verificado na nuvem".
