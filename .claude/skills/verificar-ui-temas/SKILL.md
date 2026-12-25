---
name: verificar-ui-temas
description: Verifica os temas do RenanMail (18 presets, Seguir o sistema, cor de destaque, densidade e fonte em Configurações > Aparência) em modo mock: contraste WCAG por preset, troca instantânea, persistência, ausência de flash ao abrir e axe em claro, escuro e alto contraste. Use ao mudar themes.css, themes.ts, public/theme-init.js, AppearanceSettings.tsx, SettingsPage.tsx, o efeito de tema do App.tsx ou qualquer cor em styles.css.
---

# Verificar UI de temas (mock)

Onde está: tokens de cor em `apps/client/src/themes.css` (`[data-theme="id"]`, valem em qualquer elemento, inclusive nas miniaturas); lógica em `themes.ts`; `public/theme-init.js` aplica o tema antes do primeiro paint a partir do espelho `localStorage["posta.appearance"]`; a escolha vai em `settings.theme` (`system` ou o id do preset) e o destaque próprio em `settings.accent` (`#rrggbb`). CSS não pode ter cor literal fora de `themes.css` (use `var(--...)`; texto sobre destaque usa `--on-blue`).

1. Contraste, sem navegador: `node .claude/skills/verificar-ui-temas/contraste.mjs`. AA (4,5:1) em texto, destaque, semânticas e botão de cada preset; `hc-*` exigem AAA (7:1). Tem de terminar com "0 falhas". Preset novo: some em `themes.css` (família escura precisa estar na lista de seletores da família) e em `THEMES` de `themes.ts`.
2. `pnpm -C apps/client exec tsc --noEmit` e `pnpm --filter client build`.
3. Porta 36481 (a 36480 pode ser de outro agente): `ss -ltnp | grep 36481`; suba `node_modules/.bin/vite --port 36481 --strictPort` em `apps/client`, em background.
   Mexeu em cor lida do CSS (`themes.ts`, `HtmlBody.tsx`): rode o passo 4 também contra o build de produção (`python3 -m http.server 36481` dentro de `apps/client/dist`). O build encurta `#ffffff` para `#fff`, e destaque próprio e "Personalizar" só quebram lá; toda cor lida do CSS passa por `cssHex`.
4. `PLAYWRIGHT=<pasta playwright-core> AXE=<axe.min.js> EXE=<chrome-headless-shell de ~/.cache/ms-playwright> node .claude/skills/verificar-ui-temas/verificar.mjs`. Confere: grade com >= 17 cartões; clique troca `data-theme` e o fundo; recarregar mantém o tema e o `data-theme` já existe quando o `<body>` aparece; destaque (bolinha) aplica `--blue` e "Do tema" remove; "Seguir o sistema" acompanha `prefers-color-scheme`; axe sem Critical/Serious no app e em Aparência com `light`, `dark`, `hc-light`, `hc-dark`, `nord` e `paper`; console sem erro nem aviso.
5. Prints gerados em `/home/renan/.t3/userdata/attachments/`: `posta-temas-aparencia.png` e `posta-temas-app-{padrao,nord,papel,alto-contraste}.png`. Olhe os PNG: miniaturas com lista, item selecionado e leitor coerentes com o tema, cartão ativo com marca.
6. Encerre o vite ao terminar e remova o `node_modules` do worktree se foi instalado só para isto.

Tema personalizado, estilo e preview (também no `verificar.mjs`, porta de `PORT`): "Personalizar" abre o editor inline com 9 `input[type=color][data-token]`; o preview `.pv` (sticky, `aria-hidden` + `inert`, dados fictícios; a <= 720 px vai acima das opções, menor) reflete a cor antes de salvar; texto claro sobre superfície clara mostra `.theme-warn` (contraste < 4,5:1); salvar põe o tema na grade e aplica as variáveis no `<html>`, e o espelho `posta.appearance` leva `custom` (base + vars) para o `theme-init.js`, então recarregar já nasce com o tema; Renomear e Excluir (exclusão com confirmação inline). Com editor ou renomeação abertos, Esc, Voltar e troca de seção abrem "Descartar alterações?" ("Continuar editando" / "Descartar"; Esc de novo continua editando). Cantos (`data-radius`: Retos 0 / Suaves / Médios = 6 px no `.nav-item` / Arredondados 9,6 px), Sombras (`data-shadow`), Fonte (`data-font`: Geist/Sistema/Inter/Serifada) e Barra lateral (`data-rail`) valem no `<html>` e no `.pv`. Settings novas: `customThemes` (JSON), `radius`, `shadow`, `font`, `railDensity`, `railAccounts`. Prints: `posta-aparencia-padrao.png`, `posta-aparencia-escuro-compacto.png`, `posta-aparencia-custom.png` (Inter só aparece se instalada no sistema).

E-mail HTML no tema (`HtmlBody.tsx` + `emailTheme.ts`): e-mail sem fundo próprio (`keepsOwnColors` falso) recebe `.html-body.is-themed` (sem cartão), o CSS do tema dentro do iframe e, depois de renderizar, fundo quase branco → transparente, filete claro → `--line` (só no escuro) e texto abaixo de 4,5:1 (7:1 em `hc-*`) clareado; newsletter com fundo colorido, imagem de fundo ou cor que o regex não lê fica no cartão claro com respiro. Conferir no mock com `colorScheme: "dark"`: "Planta e orçamento" e "Seu pedido #4821" sem cartão, "Últimos dias: casacos" (aba Outros) no cartão; trocar `data-theme` com a mensagem aberta refaz as cores; `pnpm --filter client test` cobre a classificação (`emailTheme.test.mjs`).

Armadilhas: toast saindo faz o axe medir cor em transição (o script espera o `.toast` sumir); `[data-theme-swap]` anima 200 ms ao trocar, então espere ~450 ms antes de medir.

Pendência conhecida (axe 4.14): `label-content-name-mismatch` nos `.contact-chip` do leitor (`title` = endereço, texto = nome) aparece em "axe no app" e já existe no master; não é regressão de tema.

## Blocos do leitor

Blocos do leitor (`.text-*`, `.invite`, `.notice`, `.fwd`): medir contraste AA em todos os temas. E-mail HTML sem fundo próprio: conferir no build de produção (cores minificadas), tema claro e "Alto contraste escuro".
