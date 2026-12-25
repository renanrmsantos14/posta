# Spec · Visual Colunas

- Projeto: feature avulsa (segunda fatia de "Posta mais moderno"; a primeira é `movimento-e-esperas`)
- Objetivo: a tela principal do Posta no desktop com a composição "Colunas" do protótipo escolhido (`prints/prototipo-colunas.png`): três colunas de altura inteira, cada uma com o seu cabeçalho, sem as faixas de cima, de comandos e de rodapé.
- Fora do escopo: função nova; dado novo do núcleo (clipe de anexo na linha da lista pede campo no `mail-core`); redesenho do celular, de Configurações, Escrever e Triagem (só não podem regredir); release.

## Cenários de aceite
Uma linha por cenário. O ID nunca muda nem é reaproveitado; cenário que sai vira `retirado`.
Prova no mock do navegador (`pnpm dev`, porta 36480), comparando com `prints/prototipo-colunas.png`.

| ID | Cenário (ação → resultado) | Estado | Prova |
|---|---|---|---|
| V1 | Abrir o app a 1440×900 no tema Claro → três colunas de altura inteira (lateral, lista, leitor), cada uma com cabeçalho de 52 px na mesma linha; não existem a faixa de cima, a faixa de comandos nem o rodapé | passou | `.verificacao/2026-12-25-colunas/t2/v1-1440-claro.png`, `largura-1280.png`, `largura-1024.png`, `painel-bottom.png`, `painel-off.png`, `tela-cheia.png`; DOM e medidas pelo roteiro da tarefa 2 |
| V2 | Olhar a lateral → marca no topo; Favoritos, Todas as contas, contas, Categorias e Pesquisas com item de 30 px e contador em texto; na base, "Sincronizado às HH:MM", versão, Sincronizar e Configurações | passou | `.verificacao/2026-12-25-colunas/t2/v2-lateral.png`, `offline-1440.png`, `offline-1024.png` (marca e rodapé); `t3/light-1440.png`, `light-1024.png`, `lateral-conta-aberta.png`, `lateral-compact.png`, `lateral-comfortable.png`, `celular-gaveta.png` (itens, rótulos, contadores, contas, trilho) |
| V3 | Olhar o cabeçalho da lista → nome da pasta, "N não lidas · escopo", Triagem em ícone e Novo email (sem Filtro: não há filtro de lista fora da busca); Foco/Outros em segmentado. Com o painel embaixo ou desligado, as ações e a busca entram nessa mesma linha | passou | `.verificacao/2026-12-25-colunas/t4/v3-cabecalho.png`, `lado-{1440,1280,1024}.png`, `bottom-*.png`, `off-*.png`, `pasta-sem-nao-lidas.png`, `conta.png`, `busca.png`, `hoje.png`, `rascunhos.png`, `agendados.png` |
| V4 | Lista em densidade Confortável → linha de 4 linhas (remetente, marcas e hora; assunto e conta; prévia em duas linhas), ponto de não lida na margem, selecionada com fundo arredondado; Compacta e Média continuam existindo | passou | `.verificacao/2026-12-25-colunas/t5/` (`default-1440.png`, `medium-1440.png`, `compact-1440.png`, `tema-dark.png`, `painel-bottom.png`); roteiro de 27 pontos: alturas 92/56/32, conta alinhada com a hora, contraste nos 18 temas |
| V5 | Abrir um e-mail → barra só de ícones no cabeçalho do leitor (arquivar, excluir, adiar · responder, responder a todos, encaminhar · estrela, fixar, mover, Mais) com os atalhos, estados e preferências de hoje; o que não cabe vai para "Mais" | passou | `.verificacao/2026-12-25-colunas/t1/v5-1440-claro.png`, `v5-1440-mais.png`, `v5-1440-sem-selecao.png`; cliques, atalhos e preferências pelo roteiro e por `verificar-ui-leitor-barra` ("tudo ok"). "Novo email" ainda está na barra até a tarefa 2 |
| V6 | Ctrl+E → foca a busca no cabeçalho do leitor; escopo, filtros e salvar pesquisa continuam acessíveis; o resultado aparece na lista | passou | `.verificacao/2026-12-25-colunas/t1/v6-busca-foco.png`, `v6-busca-menu.png`, `borda-busca-vazia.png` |
| V7 | Ler uma conversa → coluna de leitura de ~720 px; título em serifa; "N mensagens · categoria" e "Só o texto novo"; anteriores recolhidas em linha; mensagem aberta com avatar, Para/Cc e data; anexos em chips acima do corpo (decisão do Renan em 25/12: fichas no fim ficam de fora); zoom e tela cheia continuam | passou | `.verificacao/2026-12-25-colunas/t6/conversa-1440.png`, `t6b/conversa-1440.png`, `t6b/conversa-1024.png`, `t6b/conversa-1440-escuro.png`, `t6b/aberta-1440.png` (contagem com categoria, 3 linhas recolhidas, um eixo só, console limpo) |
| V8 | Trocar o painel de leitura para Embaixo, Desligado e tela cheia → cabeçalhos, barra e busca continuam visíveis e funcionando | em andamento | cabeçalho do leitor provado nos quatro modos (`.verificacao/2026-12-25-colunas/t1/v8-painel-direita.png`, `v8-painel-embaixo.png`, `v8-painel-desligado.png`, `v8-tela-cheia.png`); faltam os cabeçalhos da lateral e da lista (tarefas 2 e 4) |
| V9 | Janela a 1280 e a 1024 px (lateral em trilho) → nada cortado; ação que não cabe vai para "Mais" | em andamento | cabeçalho do leitor provado (`.verificacao/2026-12-25-colunas/t1/v9-1280.png`, `v9-1024.png`, `v9-1024-mais.png`; varredura de 1440 a 740 px); refazer com a lateral e a lista novas |
| V10 | Tema Escuro e dois temas extras → mesma estrutura, contraste AA no script de contraste | em andamento | `.verificacao/2026-12-25-colunas/t3/{light,dark,nord,paper}-{1440,1024}.png`, `aparencia.png`; `contraste.mjs` 0 falhas e `verificar-ui-temas` tudo ok (49); falta repetir com a lista e o leitor novos (tarefas 5 e 6) |
| V11 | Celular (390×844) → estrutura de hoje (gaveta, busca no topo, botão flutuante, leitor em tela cheia), sem regressão; a gaveta ganha a marca e o rodapé novos | em andamento | `.verificacao/2026-12-25-colunas/t2/v11-celular-*.png` (lista, gaveta, leitor, escrever, configurações; diferença de pixels contra o antes só nas horas e na versão solta que saiu); falta repetir ao fim das tarefas 3 a 6 |
| V12 | Abrir Configurações, Escrever, Triagem, Hoje, Rascunhos, uma busca e uma pasta vazia → sem regressão contra os prints do antes | em andamento | `.verificacao/2026-12-25-colunas/t2/v12-*.png` (configurações, escrever, triagem, hoje, rascunhos, busca, pasta vazia); falta repetir ao fim das tarefas 3 a 6 |
| V13 | Repetir os cenários de movimento (assunto que voa, marcação que desliza, Escrever nascendo do clique, tema em círculo) → continuam valendo no desenho novo | passou | `verificar-ui-movimento` tudo ok depois das tarefas 5 e 6 (o voo sai de `.subject-text` e pousa no título da coluna nova); `.verificacao/2026-12-25-colunas/t4/abas-camera-lenta.png` |
| V14 | `scripts/ui-bench.mjs` contra a base, na mesma sessão → nenhuma medida piora mais de ~10% (inclui a rolagem de 50 mil com a linha nova) | em andamento | tarefa 5, uma rodada antes e uma depois (CPU 4x): rolagem de 50 mil 38,4 → 30,9 ms por quadro, p95 64,6 → 41,2 ms; falta a medição em rodadas intercaladas contra a base |
| V15 | Rodar as skills de verificação que citam o que mudou (layout, leitor-barra, acoes, pastas, multiconta, conversas, anexos, temas, movimento, tipos-de-email, janelas) → atualizadas e passando | pendente | — |
| V16 | App instalado (Windows, Linux) e Android → mesmos cenários | não provado | só na máquina e no aparelho do Renan |
| V17 | Abrir uma mensagem em janela separada e destacar o Escrever (`?janela=mensagem`, `?janela=escrita` no mock) → a janela mostra só o leitor com o cabeçalho e a barra de ícones novos (ou só o Escrever), sem lateral nem lista; fechar, responder e arquivar continuam valendo | em andamento | no mock: `.verificacao/2026-12-25-colunas/t1/v17-janela-mensagem.png`, `v17-janela-responder.png`, `v17-janela-escrita.png`; fechar e arquivar na janela ficam para `verificar-ui-janelas` na tarefa 7 |
| V18 | Abrir cada tipo de e-mail da galeria (texto puro, newsletter, convite, encaminhado como anexo, `winmail.dat`, foto no corpo, tabela larga) → cabe na coluna de ~720 px sem rolagem lateral da página e mantém as decisões A2 a E1 do `DESIGN.md` | passou | 23 tipos do corpus a 1440, 1280 e 1024: `.verificacao/2026-12-25-colunas/t6/tipos/` e `medidas.json` (sem rolagem lateral, nada fora da coluna); celular sem diferença de pixels |

Estados: `pendente` · `em andamento` · `passou` · `passou (local)` · `falhou` · `não provado` · `retirado`.
`passou` só com prova na superfície que ele usa (link do print, vídeo, PR ou saída). Código pronto sem essa prova é `em andamento`.

## Dados e schema
Nenhum. Só interface (`apps/client`). A hora da última sincronização fica guardada no cliente; o `mail-core` não muda.

## Quem depende do que muda
Mapa completo em `mapa.md` (arquivo, linha e seletor de cada área).
- Casca: `.app` e `.route` (`styles.css`), `layout/primitives.tsx`, `App.tsx`, `TopBar.tsx`, `CommandBar.tsx`, `commands.ts`. Dependem dela: Configurações (mesma área da grade), painel Embaixo/Desligado/tela cheia, impressão e as janelas separadas (`popout.ts`, `popout.css`, `usePopout.ts`: escondem lateral e lista por `html[data-janela]`). Cenários V1, V5, V6, V8, V12, V17.
- Lista: `MessageList.tsx` (`ROW_H`), `ListParts.tsx`, `Skeletons.tsx`, `AppearancePreview.tsx`. Dependem: Hoje, Rascunhos, Agendados (mesma `.row`), virtualização. V3, V4, V12, V14.
- Leitor: `ReaderPane.tsx`, `Attachments.tsx`. Dependem: bolhas e Escrever (mesmo `.chip`), voo do título, a espera com a forma da conversa e os blocos de corpo que entraram na v0.1.60 (`TextBody.tsx`, `MessageExtras.tsx`, `HtmlBody.tsx`, `emailTheme.ts`). V7, V13, V18.
- Temas: `themes.css` (18 temas e o personalizado), miniaturas e prévia de Aparência, `contraste.mjs`. V10.
- Celular: mesmos componentes com outro CSS; `MobileActions.tsx` é à parte. V11.
- Medidor e scripts das skills leem seletores (`.row`, `.list-title`, `.nav-item[title]`, `input[type="search"]`, `aria-label="Configurações"`, `.cmdbar-host .cmd`, `.rail .acct-head`): mantêm o nome ou o script muda junto. V14, V15.

## Irreversível
Nada. O merge na `master` publica release para todos: só com o ok do Renan.
