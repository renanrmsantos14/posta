# Posta · mapa do código atual contra o desenho "Colunas"

Base: `/home/user/posta`, branch `claude/bold-mendel-np91g0`, lida em 25/12/2026 com o PR de movimento ainda aberto na mesma árvore (linhas podem andar; vale o seletor ou a função). Caminhos relativos a `apps/client/src/` salvo indicação. Desenho: `macro/l2-colunas/{print.png,index.html,style.css}` do scratchpad. Tamanhos são **estimativa** (linhas mexidas), não medição. Nada foi executado: só leitura.

## 1. Esqueleto de layout hoje

- **Grade externa** `.app` (`styles.css:78`): uma coluna, linhas `auto auto minmax(0,1fr) auto`, áreas `top / cmd / route / status`. Quem ocupa: `.topbar` (`:89`, estilo em `:1240`), `.cmdbar-host` (`:90`, `:1275`), `.route` (`:91`), `.statusbar` (`:98`, 16 px).
- **Grade interna** `.route` (`:91`): colunas `var(--rail-w) var(--list-w) minmax(0,1fr)`, áreas `rail list reader`. Componentes em `layout/primitives.tsx`: `AppShell` (`:8`), `RouteLayout` (`:13`), `PageLayout` (`:18`, gera `.page.rail | .list-pane | .reader` com `data-area`).
- **Montagem** em `App.tsx`: `<AppShell>` `:1997` → `<TopBar>` `:2000` → `<CommandBar>` `:2006` → `<RouteLayout>` `:2010` (`rail()` `:1969`, lista `:2015-2059`, `.resizers` `:2072`, `<ReaderPane>` `:2089`) → `<NavDrawer>` `:2122`, `<Fab>` `:2180`, `footer.statusbar > .version` `:2184`.
- **Larguras**: `--rail-w/--list-w/--list-h` com padrão 232/360/320 px (`styles.css:78`), sobrepostas por `layoutVars` (`App.tsx:338`: `--rail-pref`, `--list-pref`, `--list-h-pref`). Limites em `RAIL`, `LIST`, `LIST_H`, `MIN_READER` (`App.tsx:88-91`: 180–360, 280–720, mín. 140, leitor mín. 360). Persistem em `settings["w:rail"]`, `["w:list"]`, `["h:list"]`. `listMax()` (`:344`) mede `.rail` por `querySelector`.
- **Redimensionadores**: `Resizer.tsx` (`div.resizer[data-edge][data-axis]`, passo 16, clique duplo restaura); CSS `.resizer` `:829`, posicionado por `left: var(--rail-w)` e `calc(var(--rail-w) + var(--list-w))`.
- **Painel de leitura** (`const pane`, `App.tsx:333`, vira `data-pane`): regras só em `@media (min-width:721px)` (`styles.css:842`): `bottom` (`:844`, leitor embaixo da lista, `--list-h`), `off` (`:850`, sem leitor), `data-full` (`:853`, só o leitor, `.back` aparece, `.message` até 1100 px).
- **Lateral recolhida**: `@media (max-width:1080px)` (`:866`, `:1523`) faz `--rail-w: 64px`, esconde rótulos e o redimensionador da lateral. **Gaveta**: `NavDrawer.tsx` + o mesmo `Rail` com `variant="drawer"` (`aside.rail-panel`, `:1488`).
- **Corte de 720 px**: `useNarrow` (`layout/narrow.ts`), `motion.ts` e `NavDrawer.tsx` repetem o número. CSS em quatro blocos (`:859`, `:881`, `:1024`, `:1375`): `.route` vira uma coluna só com a lista; `.rail` e `.cmdbar-host` somem; leitor `position:fixed; inset:0` que entra pela direita (`.app[data-reader]`); `.statusbar` com altura 0; Escrever em tela cheia; `.actions.mobile-actions` fixa no rodapé; título da lista com 24 px e `.focus-tabs` em cápsula.
- **Preferências que mexem no layout**: `SettingsPage.tsx:245-272` (`focusTabs`, `preview`, `group`, `pane`, `swipeRight/Left`) e `AppearanceSettings.tsx` (`toolbarHidden` `:140`, `railDensity` `:252`, `railAccounts` `:256`, `density` `:262`, `size` `:266`, `toolbar` `:270`, `toolbarLabels` `:274`, `radius/shadow/font` `:291-299`). Gravadas por `changeSetting` (`App.tsx:968`); no mock em `localStorage["posta-mock-settings"]` (`mock.ts:197`).
- **Janela**: 1280×820, mínimo 360×480 (`src-tauri/tauri.conf.json:17-21`); não há barra de título própria (busca por `data-tauri-drag-region` vazia). A 1280 px o desenho dá 224 + 372 + 684 para o leitor (o print é 1440).

**O que o desenho muda na estrutura**: some a faixa de cima (`top`), a faixa de comandos (`cmd`) e o rodapé (`status`); cada coluna ganha cabeçalho próprio de 52 px (`--head`); lateral 224 px, lista 372 px.

## 2. Área por área

| Área | Hoje (componente · CSS) | O desenho pede | Já existe, só muda de lugar | Falta | Est. TSX / CSS |
|---|---|---|---|---|---|
| Lateral | `Rail.tsx` (`item()` `:79`, `extras` `:104`, `section()` `:122`, rótulos `:149-187`, "Adicionar conta" `:194`), `FolderTree.tsx`; `.rail` `:110`, `.nav-item` `:125`, `.count` `:148`, `.rail-label` `:160`, `.acct-head` `:1457` | Cabeçalho com a marca em serifa; rótulos 11,5 px sem maiúsculas; item de 30 px raio 8; contador em texto; conta com seta | Grupos, seções por conta (`aria-expanded`), categorias; `.brand` (`:119`, hoje em `TopBar.tsx:47`) | Cabeçalho e rodapé (ver "Rodapé"); o desenho não mostra Hoje/Rascunhos/Agendados/Caixa de saída, Pesquisas nem o trilho de 64 px | 60 / 90 |
| Cabeçalho da lista | `ListHead` (`ListParts.tsx:10`); `.list-head` `:249`, `.list-title` `:250`, `.triage-open` (`triage.css:288`) | Título + "20 não lidas · Todas as contas"; ícones Filtro, Triagem, Novo email (quadrado escuro) | Título, escopo (`listScope`, `App.tsx:1987`), `onTriage` (`openTriage` `:1582`), contagem (`unreadOf` `:303`, `api.unreadCounts` `:252`), ação "Novo email" (comando `new`) | Subtítulo; botão Filtro fora da busca (hoje `.filter-btn` em `TopBar.tsx:67` insere filtro na consulta); Triagem vira ícone | 45 / 50 |
| Abas Foco/Outros | mesmo `ListHead`, `.focus-tabs[role=tablist]`; `:251` (sublinhado azul em `::before`) | Segmentado de 28 px, fundo de campo, aba ativa branca | Marcação, contagem `.tab-n`, setas; no celular já é cápsula (bloco `:881`) | Só CSS; a marcação que desliza do `motion.ts` (`GLIDES`) anima o `::before` da aba; `.seg` já é das Configurações (`:1013`) | 5 / 30 |
| Linha e grupos | `RowView` (`MessageList.tsx:85`), `ROW_H`/`HEAD_H`, `groupOf` `:62`; `.list-spacer > .row` `:273`, `.row` `:291`, `.group-h` `:269`, listra da conta `:1481` | 92 px em 4 linhas (remetente + nº + clipe/alfinete/estrela + hora; assunto + nome da conta; prévia em 2 linhas); ponto de 8 px; selecionada com fundo azul claro arredondado; fio que some | Todos os filhos (`.dot`, `.from`, `.thread-n`, `.date`, `.star`, `.subject`, `.acct`, `.pin-mark`, `.snippet`) | Clipe: `MessageSummary` não tem anexo (`crates/mail-core/src/store.rs:228`; só `Candidate.has_attachment` em `rules.rs:105`); altura nova espalha em `ROW_H`, esqueletos (`:441`, `Skeletons.tsx`), `AppearancePreview.tsx`; `.row-tools` `:285`, `.check`, deslize | 40 / 120 |
| Barra do leitor | `CommandBar.tsx`, `commands.ts`; `:1275-1313` | Só ícones 32×32 em 3 grupos + "Mais", dentro do cabeçalho do leitor | Tudo (ver seção 3) | Lugar novo, ordem nova, limiares de largura | 50 / 70 |
| Busca | `TopBar.tsx:48-93` (`.searchbox`, `.scope-chip`, `.filter-btn`, salvar pesquisa); `:1250` | Campo de 220 px "Buscar Ctrl+E" à direita do cabeçalho do leitor | Campo, `searchRef`, atalho (`App.tsx:1884`) | Casa para escopo, filtro, salvar pesquisa e selo Offline (`Offline.tsx`, `OfflineBadge`) | 70 / 40 |
| Cabeçalho da conversa | `ReaderPane` (`ReaderPane.tsx:225`): `h1` `:248`, `.thread-bar` `:251`; `.message` `:383` (máx. 960, margem 40), `.message h1` `:395` | Coluna de 720 px com margem 64/60; título serifa 32 px; "4 mensagens · ● Trabalho" e "Só o texto novo" à direita | Título já é `500 32px` serifa; botão "Só o texto novo"; ponto de categoria (`FolderTree.tsx`) | Contagem e categoria na meta; larguras | 20 / 30 |
| Mensagens recolhidas | `button.thread-fold` (`:269`); `.thread-fold` `:1052` (cartão com borda) | Linha com fio, avatar redondo de 24 px fora da coluna, nome · trecho · data | Dados e clique | Só CSS; avatar hoje é quadrado | 5 / 35 |
| Mensagem aberta | `MessageView` `:138` (`.meta` `:142`), `Recipients` `:68`, `ZoomControls` (`HtmlBody.tsx:107`), `.expand-btn`; `.meta` `:402`, `.meta-to` `:1356` | Avatar redondo 34 px fora da coluna, nome + endereço, data por extenso, "Para … · Cc …" em texto, corpo 15,5/26 | Nome, endereço, data (`fmtLong`, `dates.ts:11`) | Zoom, tela cheia/recolher e chips de contato não aparecem no desenho; corpo HTML tem fonte própria (`HtmlBody.tsx:17`, 15px/1.55 no iframe) | 30 / 50 |
| Anexos | `Attachments.tsx` (30 linhas), **antes** do corpo (`MessageBody`, `ReaderPane.tsx:197`); `.chip.attachment` `:988` | No fim: "3 anexos", grade de 3 fichas de 64 px com ícone por tipo e "PDF · 2,4 MB" | Salvar, abrir, arrastar para fora, tamanho | Tipo legível a partir do `mime`; `.chip` é partilhado com Escrever e com as bolhas (`Bubbles.tsx`) | 40 / 40 |
| Rodapé/estado | `footer.statusbar > .version` (`App.tsx:2184`); `.version` `:801` (fixa, z 40); sincronizar e Configurações em `TopBar.tsx:97-103` | No pé da lateral: "Sincronizado às 20:14 · v0.1.57" + ícones Sincronizar e Configurações | Versão, `onSync`, `onSettings`, `syncing` (`App.tsx:145`) | Hora da última sincronização: não existe (busca por `lastSync`, `syncedAt`, "Sincronizado" vazia) | 15 / 20 |

## 3. Barra de comandos

**Regras de hoje**
- `buildCommands` (`commands.ts:40-62`) devolve 15 comandos com `pri` (1–15), `group` (0–6), `kbd`, `disabled`, `pressed`, `menu`. Ordem: Novo (primário) | Excluir, Arquivar | Responder, a todos, Encaminhar | Mover | Lida/Não lida, Estrela, Fixar | Adiar, Categoria | Imprimir, .eml, Phishing. Alvo = marcados na lista ou a conversa aberta. Rótulos mudam pelo contexto (Lixeira: "Excluir de vez").
- `CommandBar.tsx:30`: tira os desligados na preferência (`hidden`) **antes** de tudo, então eles também não entram no "Mais". Separador quando muda o `group`. `hiddenIds()` (`:41`) mede no DOM quem ficou `display:none` ou cortado; `more()` (`:59`) monta o menu "Mais ações" com esses. Consequência útil: esconder um `.cmd-slot` por CSS já o manda para o "Mais", sem código.
- Largura por container query (`.cmdbar-host{container: cmd}` `:1275`): rótulos aparecem a 1240/1380/1800 px (`:1298-1300`); pares de `data-pri` somem a 883/779/675/597/480/389 px (`:1307-1312`; não vi regra para o `pri` 15); "Mais" some acima de 885 px (`:1313`).
- Preferências: tamanho `s/m/l` (`:1277-1279`, ícone 16/18/20), rótulos `auto/always/icons` (`:1301-1306`), botões visíveis (`TOOLBAR_ITEMS`, `commands.ts:33`).
- Atalhos não passam pela barra: `shortcutOf` (`shortcuts.ts`) + o tratador em `App.tsx:1835-1903`. Mover a barra não os afeta.

**Para virar barra de ícones na coluna do leitor**
1. O contêiner da query passa a ser o cabeçalho do leitor. Espaço útil (estimativa por conta): ~500 px a 1440, ~350 a 1280, ~250 a 1024 com trilho, contra ~380 px dos 10 ícones do desenho. O estouro em "Mais" vira regra em janela pequena: os limiares de `:1307-1313` precisam ser recalibrados.
2. "Novo email" sai da barra (vai para o cabeçalho da lista): somem `pri` 1, `data-primary` e as exceções de rótulo do primário (`:1306`).
3. Ordem do desenho (Arquivar, Excluir, Adiar | Responder… | Estrela, Fixar, Mover) pede novos `pri` e `group` em `commands.ts`; Lida/Não lida, Categoria, Imprimir, .eml e Phishing ficam sempre no "Mais" (regra CSS por `data-pri`).
4. `labels="icons"` já existe; "Sempre" (rótulos com rolagem) não cabe na coluna. Tamanho e "botões visíveis" seguem funcionando como estão.
5. Com painel "Desligado" o leitor é `display:none` (`:850`): a barra sumiria junto. Sobram `BulkBar` (`ListParts.tsx:54`), `.row-tools` e atalhos. Com painel "Embaixo" a barra iria para o meio da tela.
6. `MobileActions.tsx` é implementação à parte (não usa `buildCommands`): nada do que mudar aqui chega ao celular.

**Busca**: mora inteira em `TopBar.tsx` e depende de `query/onQuery`, `searchRef`, `folderLabel`, `scope/canScopeAll/onScope`, `onFilter` (`SEARCH_FILTERS`, `productivity.ts:245`), `onSaveSearch`; o resultado aparece na lista (`.result-meta` `:246` com "Buscar no servidor"). No celular a `TopBar` continua sendo a barra de cima (botão da gaveta `:43` + busca).

**Sugestão de estrutura**: cabeçalhos como áreas da grade `.route` (linha nova de 52 px), não como filhos de `.reader`. Assim "Embaixo/Desligado/Tela cheia" só trocam `grid-template-areas`, a busca nunca some e `.reader` continua rolando inteiro (`:377`), sem `sticky` e sem mexer no voo do título (`landTitle`, `ReaderPane.tsx:228`).

## 4. Temas

- `themes.css` (318 linhas): 18 temas (`themes.ts`, `THEMES`). Base em `:root, [data-theme="light"]` (`:5-18`); cada preset redefine o núcleo (`--bg, --surface, --rail, --text, --strong, --muted, --faint, --line, --selected, --blue-bg, --blue`); família escura partilha semânticas (`:21-40`). Tema personalizado: 9 tokens editáveis (`TOKENS`), o resto derivado em `customVars`; lista de variáveis próprias em `OWNED_VARS`.
- **Já bate com o padrão**: destaque `--blue #1f6c9f` (= `--accent` do desenho), botão escuro `--btn #111` / `--btn-text #fff` (= `--primary`), superfície `#fff`, estrela `--star`, título em Newsreader, cores de categoria.
- **Não bate**: lateral quente `--rail #f7f6f3` (desenho `#f5f5f5`), `--bg #fbfbfa`, `--line #eaeaea` (desenho `#e6e6e6`), `--selected #f1f0ec` (desenho preto a 6,5%), `--blue-bg #e1f3fe` (desenho `--accent-soft #edf3f7`, bem mais claro), corpo `14px/1.6` (`styles.css:62`; desenho 13,5/18).
- **Tokens que faltam**: `--line-soft` (fio entre linhas e mensagens), `--field` (fundo da busca e do segmentado), `--accent-soft` (linha selecionada), `--head` (altura do cabeçalho). Derivados por `color-mix` na base valem para os 18 presets e para os personalizados sem tocar em cada um.
- **Travas**: a skill `verificar-ui-temas` proíbe cor literal fora de `themes.css`, e o desenho tem várias (`#3b3b3b`, `#5a5a5a`…); `contraste.mjs` só lê hexadecimal (trata `color-mix` apenas no `btn-hover`), então par novo com token derivado precisa de ajuste no script; miniaturas `.mini*` (`:1408`) e a prévia `.pv*` (`:1626`, `AppearancePreview.tsx`) desenham lateral, lista e leitor e precisam acompanhar.

## 5. Celular (até 720 px) e Android

- **Hoje**: barra de cima com botão da gaveta + busca (`TopBar.tsx:43-49`, `padding: var(--sa-top)` no bloco `:1375`); gaveta (`NavDrawer.tsx`, fecha com o Voltar via `history`); botão flutuante Escrever (`Fab.tsx`, some ao rolar); leitor em tela cheia com `.back`; `MobileActions.tsx` no rodapé; lista sempre em densidade média (`const density`, `App.tsx:321`); conta vira ponto no remetente; deslize na linha; puxar para sincronizar; áreas seguras `--sa-*` (`safeArea.ts`).
- **O que o redesenho de desktop pode quebrar**:
  1. Regra nova sem `@media (min-width:721px)` vaza para o celular; os blocos de celular ficam espalhados (`:859`, `:881`, `:1024`, `:1375`) e ganham só pela ordem no arquivo.
  2. `TopBar` desmembrada: o celular precisa continuar com gaveta + busca + filtro (o roteiro de `verificar-ui-layout` confere `.filter-btn` dentro da `.searchbox` e `.sync-btn` invisível).
  3. `Rail` é a mesma na gaveta: marca e rodapé novos aparecem lá também (pode ser bom: hoje não há Sincronizar visível no celular).
  4. `ROW_H.medium` de 56 px é o que o celular usa e o que as skills conferem; a linha de 92 px não pode trocar esse valor sem decisão.
  5. Cabeçalho do leitor (barra + busca) não pode entrar no leitor de tela cheia, que já tem `.back` e a barra do rodapé.
- App Android real, teclado e áreas seguras no aparelho: **não verificável na nuvem**.

## 6. Outras telas que dividem a casca ou o CSS

| Tela | O que compartilha | Risco |
|---|---|---|
| Configurações (`SettingsPage.tsx`) | Ocupa `grid-area: route` e esconde `.topbar/.cmdbar-host/.route` (`:1022-1023`); `.settings-nav` usa `--rail` e `.nav-item`; `.seg` (`:1013`) | Alto: mudar `.nav-item`, `--rail` ou as linhas da `.app` muda esta tela; o botão novo precisa manter `aria-label="Configurações"` |
| Escrever (`Composer.tsx`) | `section.composer` fixa (`:679`, z 20); `.icon-btn`, `.btn`, `.chip`, `.cmd-sep`; nasce do ponto do clique (`composerIn`) | Médio: `.chip` e `.cmd-sep` |
| Triagem (`CardTriage.tsx`, `triage.css`) | Tela cheia própria (`.tri-*`); só `.btn`, `.acct-dot`, tokens; entrada pelo botão `.triage-open` | Baixo |
| Hoje, Rascunhos, Agendados, Caixa de saída (`TodayPane.tsx`, `DraftLists.tsx`, `Offline.tsx`) | `li.row` com `.dot/.from/.date/.subject/.snippet`; `.today*` `:1651` | Alto ao mexer na grade de `.row` (`:291`): separar da linha virtualizada (`:273`) |
| Resultados de busca | Mesma `MessageList` + `.result-meta`; pesquisas salvas na lateral; `SearchDialog.tsx` | Médio: depende de onde a busca for morar |
| Vazios e esperas | `.empty` `:429`, `.reader-empty` `:378`, esqueletos `:441` (alturas iguais às da linha) | Médio: seguem `ROW_H` |
| Diálogos | `.overlay/.dialog` `:477`, `.confirm` `:585`, `.confirm.scrim` `:814`; confirmações são filhas do `ReaderPane` | Baixo; posição relativa ao leitor **não confirmada** |
| Menus de contexto | `ContextMenu.tsx` (portal, `.ctx-menu` `:1317`); `rowContext`/`readerContext`/`folderContext` (`App.tsx:1789-1805`); também o "Mais" | Baixo |
| Impressão | `@media print` `:1230` lista os blocos a esconder | Baixo: incluir os cabeçalhos novos |

## 7. Verificação

**Skills que cobrem os arquivos** (`.claude/skills/`, índice em `verificar-index.md`):
- `verificar-ui-layout`: redimensionadores, tela cheia, modos do painel, 390×844, áreas seguras; descreve a grade "top/cmd/route/status". Precisa ser reescrita na fatia da casca.
- `verificar-ui-leitor-barra` (+ `verificar.mjs`): tamanho e rótulos da barra, botão desligado, zoom; o script lê `.cmdbar-host`, `.cmd`, `.cmd-label`, `.cmdbar`.
- `verificar-ui-acoes`: barra em uma linha a 1024/1280/1440, varredura de largura, atalhos, `.bulk`, `.row-tools`, alturas por densidade.
- `verificar-ui-pastas`: contador sem cruzar ícone a 1280/1024; "`.topbar` 34 + `.cmdbar-host` 26 = 60 px" deixa de valer.
- `verificar-ui-multiconta` (+ `check.cjs`): `.rail .acct-head`, `.rail .rail-label`, `.rail-section[aria-label="Todas as contas"]`, listra de 3 px por conta, gaveta.
- `verificar-ui-conversas`: `.thread-n`, `.thread-msg`, `.thread-fold`, `.bubble`, `.chip.attachment`.
- `verificar-anexos`: 3 anexos em "Planta e orçamento", ícone de imagem, aviso "Salvo em…".
- `verificar-ui-temas` (+ `contraste.mjs`, `verificar.mjs`): AA em tudo, AAA nos `hc-*`, sem cor literal, prévia e miniaturas.
- `verificar-ui-desempenho`: roda o `ui-bench`, nada piora mais de ~10%.
- `verificar-ui-lista-paginada`, `-pesquisas`, `-produtividade`, `-imagens`, `-rascunhos`, `verificar-conforto`: usam lista, busca, filtro, faixas do leitor e impressão. Dos scripts abri por busca só os trechos com seletor; o resto **não confirmado**.
- O PR de movimento vai criar `verificar-ui-movimento` (tarefa 4 de `docs/features/movimento-e-esperas/estado.md`).

**Testes do cliente**: só lógica pura em `node --test` (`phishing`, `when`, `sendReport`, `triage`, `bubbleText`, `emailTheme`, `signatures`, `richtext`, `mailto`). Nenhum teste de componente nem visual: a prova é print no mock mais as skills.

**`scripts/ui-bench.mjs`** (145 linhas, build de produção em mock, CPU 4×, 1280×820) mede abertura, abrir e-mail, trocar de pasta, busca, Configurações, Escrever, rolagem com 50 mil linhas e abertura sem painel. Depende de: `.row`, `h1` dentro de `.reader`, `.nav-item` com `title` "Enviados"/"Caixa de entrada", `.list-title` contendo o nome da pasta, `input[type="search"]`, `.list-spacer`, `button[aria-label="Configurações"]`, `.settings-page`, `.settings-back`, `.composer` (via Ctrl+N), `.list`, `window.__mockMany`, `.app[data-full]`.

## 8. Proposta de fatias

| # | Fatia | Arquivos principais | Depende de | Risco principal | Est. |
|---|---|---|---|---|---|
| 1 | **Leitor com cabeçalho próprio**: barra de ícones + busca descem para a coluna do leitor; some a faixa de comandos; tokens `--head`, `--field`, `--line-soft` | `styles.css` (`.app`, `.route`, `:1275-1313`), `App.tsx` (`:1997-2010`), `CommandBar.tsx`, `commands.ts`, `TopBar.tsx` (extrair a busca), `themes.css` | PR de movimento mergeado | Painel "Embaixo/Desligado/Tela cheia" e janela estreita | ~400 |
| 2 | **Lateral com marca e rodapé; lista com Novo email**: some a faixa de cima e o rodapé no desktop | `Rail.tsx`, `ListParts.tsx`, `TopBar.tsx` (fica só para o celular), `App.tsx` (`:2000`, `:2184`), `styles.css` (`.topbar`, `.statusbar`, `.version`, impressão) | 1 | Configurações (mesma área da grade) e a gaveta do celular | ~350 |
| 3 | **Lateral nova**: itens de 30 px, rótulos, contadores, contas, trilho de 64 px; ajuste do tema padrão para neutro | `styles.css` (`:110-160`, `:1448-1476`), `Rail.tsx`, `FolderTree.tsx`, `themes.css`, `AppearancePreview.tsx` | 2 | `.nav-item` partilhado com Configurações e com a marcação que desliza | ~250 |
| 4 | **Cabeçalho da lista e segmentado**: "N não lidas · escopo", Filtro e Triagem em ícone, Foco/Outros segmentado | `ListParts.tsx`, `App.tsx` (props), `styles.css` (`:249-263`), `triage.css:288`, `motion.ts` (`GLIDES`) | 2 | Marcação deslizante da aba; versão de celular da cápsula | ~200 |
| 5 | **Linha de 4 linhas**: nova grade, seleção arredondada, fio, conta em texto, grupos | `MessageList.tsx` (`RowView`, `ROW_H`), `styles.css` (`:269-362`, `:441-474`, `:1481`), `Skeletons.tsx`, `AppearancePreview.tsx` | 4 | Desempenho com 50 mil linhas e as telas que reusam `.row` | ~350 |
| 6 | **Conversa e anexos**: coluna de 720 px, meta, recolhidas em linha, mensagem aberta, fichas de anexo no fim | `ReaderPane.tsx`, `Attachments.tsx`, `styles.css` (`:383-410`, `:977-991`, `:1052-1064`, `:1356`, `:1665`) | 1 | Voo do título (`.message h1`), bolhas e Escrever que partilham `.chip` | ~400 |

- Cada fatia atualiza no mesmo PR as skills que cita e roda o `ui-bench` contra a base. Se a 6 passar de 600, os anexos saem para um PR 7.
- **Faria primeiro a 1.** É a que carrega mais regra escondida (largura por container query, preferências, "Mais", atalho da busca, três modos de painel) e a que define a altura e a largura do cabeçalho de que a 2 e a 6 dependem; errar aqui custa menos antes do resto. Quase não toca a lista, então o `ui-bench` corre pouco risco.
- **Ponto fraco**: a 1 mexe nos mesmos arquivos do PR de movimento (diff aberto de ~170 linhas em 11 arquivos, entre eles `App.tsx`, `styles.css` e `ReaderPane.tsx`, ainda crescendo) e deixa a tela mista até a 2 (faixa de cima só com marca e três ícones). **Alternativa**: começar pela 5 + 4 (lista), que não depende da casca e entrega o maior ganho visual, deixando a casca para o fim.

## 9. Dúvidas para o dono e riscos técnicos

**Dúvidas (produto)**
1. Painel de leitura "Embaixo" e "Desligado" e as três densidades (32/56/78 px) continuam? O desenho só mostra leitor à direita e linha de 92 px (seria a nova "Confortável" ou a única?).
2. A barra de comandos segue configurável (tamanho, rótulos Auto/Sempre/Só ícones, quais botões) ou passa a ser fixa em ícones, com Lida/Não lida, Categoria, Imprimir, .eml e Phishing só no "Mais"?
3. O que existe hoje e não está no print: Hoje/Rascunhos/Agendados/Caixa de saída e pesquisas salvas na lateral, "Adicionar conta", escopo da busca, salvar pesquisa, selo Offline, zoom e tela cheia do leitor. Ficam onde? E o que pede dado novo (clipe de anexo na linha, "Sincronizado às 20:14") entra agora ou depois?
4. O neutro do desenho vira o tema "Claro" padrão (sai o tom quente) e os outros 17 temas só herdam a estrutura? A listra colorida por conta na linha sai em favor do nome da conta em texto?
5. Cada fatia vai ao ar sozinha (merge na `master` publica release, o app fica misto por alguns dias) ou tudo junta numa branch de redesenho e publica de uma vez?

**Riscos técnicos**
1. Conflito com o PR de movimento: mesmos arquivos, e `motion.ts` depende de `.rail`, `.focus-tabs` (`::before`), `[data-rid] .subject`, `.reader` e `.message h1`.
2. Altura fixa da linha (`ROW_H`) amarra virtualização, esqueletos, prévia de Aparência, skills e a rolagem de 50 mil do `ui-bench`.
3. Barra e busca dentro da coluna do leitor com painel "Desligado/Embaixo", tela cheia, trilho de 64 px e celular: precisa de casa que nunca some (`searchRef` é alvo de Ctrl+E e `/`).
4. Temas: tokens novos nos 18 presets e nos personalizados, `contraste.mjs` que só lê hexadecimal, proibição de cor literal, miniaturas e prévia.
5. Verificação presa a seletores: `ui-bench.mjs` e os scripts das skills quebram em silêncio se `.row`, `.list-title`, `.nav-item[title]`, `input[type="search"]`, `aria-label="Configurações"`, `.cmdbar-host .cmd` ou `.rail .acct-head` mudarem de nome ou de lugar.
