# Design do Posta (RenanMail)

Decisões visuais que valem para toda tela. Tokens e temas: `apps/client/src/themes.css`. Componentes: `apps/client/src/styles.css`.

## Tom
- Consolidado e minimalista, sem ser seco: superfície chapada, fio de 1 px e um destaque só (`--blue`). Sem degradê decorativo, sem vidro (`backdrop-filter`), sem brilho.
- Tipos: Geist no texto, Geist Mono em atalhos e números, Newsreader (serifa) nos títulos (e-mail, página, diálogo) e na marca.
- Cor só por token (`--bg --surface --rail --text --strong --muted --faint --line --hover --selected --blue --blue-bg`). Cor literal fora de `themes.css` não entra.
- Cantos `--r6`, `--r8` e `--r12`. Sombra só no que flutua (Escrever, diálogo, menu).

## Casca (desktop)
- Três colunas de altura inteira (lateral, lista, leitor), cada uma com o seu cabeçalho de `--head` (52 px) na mesma linha. O cabeçalho do leitor é uma linha da grade `.route`, não filho do leitor: nunca rola nem some. Não há faixa de cima nem rodapé global. Até 720 px de largura (celular) a casca é a de antes: barra superior com gaveta, busca e ações, e botão flutuante para escrever.
- Painel de leitura embaixo ou desligado: não há linha só de ações. Título da pasta, ações da mensagem, busca, Ordenar, Triagem e Novo email dividem uma linha de `--head`; o que não cabe da barra vai para "Mais". Em tela cheia o cabeçalho do leitor volta a ser a linha do leitor.
- "Ordenar por" é um ícone de 32 px no cabeçalho da lista, antes da Triagem; fora da ordem padrão mostra a chave ativa em azul ("Remetente ↑") e o título encolhe com reticências. Some na busca, na caixa de saída, em Hoje e nos rascunhos. No celular fica depois de Foco/Outros.
- Tema Claro (padrão): neutros puros, sem tom quente. Lateral `#f5f5f5`, superfície branca, texto `#262626`, fio `#e6e6e6`; o azul fica para não lida, link e destaque. Os outros 17 temas mantêm as cores e herdam só a estrutura.
- Itens da lateral: 30 px de altura (26 na densidade Compacta, 36 na Confortável; 44 no toque), 13,5 px, peso 450; o ativo vai a 600 sobre `--selected`. Ícone em traço regular, `--muted`. Contador em texto de 12 px em `--faint`, sem pílula. Rótulo de seção com 26 px, 11,5 px, sem caixa alta. O cabeçalho de cada conta é um rótulo de seção que abre e fecha: nome, seta, contador na ponta; as pastas dela não têm recuo.
- Lateral: a marca "RenanMail" (serifa, 19 px) no cabeçalho; no trilho de 64 px vira "R". As pastas rolam no meio e o rodapé fica preso embaixo: "Sincronizado às HH:MM" (com a data se não foi hoje) e a versão em duas linhas discretas, depois Sincronizar e Configurações em ícone de 28 px. Sem conexão, o selo Offline toma o lugar da hora. No trilho ficam só os dois ícones (a hora vai para a dica do Sincronizar) e o selo vira ícone. A gaveta do celular usa a mesma marca e o mesmo rodapé.
- Cabeçalho da lista (`.list-bar`): nome da pasta (15 px, peso 650) e, embaixo, "N não lidas · escopo" em 12 px `--faint` (sem não lidas fica só o escopo; com uma conta só e nada por ler, só o nome). À direita, Triagem em ícone e "Novo email", o único botão cheio da casca (quadrado de 32 px em `--btn`, só ícone, `title` com o atalho; não é desligável). Fio de baixo em `--line-soft`. Não há botão de filtro: os filtros que existem são os da busca.
- Foco/Outros: controle segmentado de 28 px em `--field`, na largura da coluna (no máximo 480 px); a aba ativa é a peça em `--surface` com fio, peso 600. Contadores em texto. A peça desliza de uma aba à outra quando a troca vem do ponteiro.
- Cabeçalho do leitor (`.reader-head`): ações à esquerda, busca à direita, fio de baixo em `--line-soft`. Na janela separada da mensagem fica só a barra.
- Linha da lista (desktop): peça arredondada (`--r8`) recuada 8 px da coluna, fio `--line-soft` a partir do eixo do texto. A aberta fica em `--accent-soft`, sem barra lateral; a listra da cor da conta continua na borda da peça. Não lida: ponto de 7 px e remetente e assunto em peso 600. Três densidades, de altura fixa (a lista é virtualizada): Confortável, o padrão, com 92 px e quatro linhas (remetente, conversa, hora e estrela; assunto com fixada, importância e categoria, e a conta em texto à direita; prévia em até duas linhas); Média com 56 px (remetente e hora; conta em etiqueta e assunto); Compacta com 32 px numa linha só. Com "Prévia do texto" desligada a Confortável vira a Média. As ações do ponteiro ocupam só a primeira linha. No celular a linha é a de antes.
- Leitor ao lado da lista: uma coluna de leitura de até 720 px presa à margem esquerda (`--read-gut`: 64 px quando a coluna cabe, encolhendo com o painel até 32 px). Título, "Só o texto novo", mensagens recolhidas, remetente, Para/Cc, anexos e corpo começam no mesmo eixo, e o primeiro ícone da barra de ações cai nele; a busca termina onde a coluna termina. Painel embaixo: a mesma coluna de 720 px, no centro. Tela cheia (e painel desligado, que abre a mensagem assim): coluna de até 1020 px no centro. Janela separada: a largura da janela. No celular, como antes.
- Barra de ações: só ícones (peso regular; ligado vira preenchido, a estrela em `--star`), botão de 32 px com canto `--r8`, três grupos separados por um fio: arquivar, excluir, adiar · responder, responder a todos, encaminhar · estrela, fixar, mover. Todo ícone tem `aria-label` e `title` com o nome e o atalho. Sem seleção os ícones ficam desligados, não somem.
- "Mais": o que não cabe na largura sai da barra pelo fim (a ordem da barra é a ordem de importância) e aparece no "Mais", que nunca some. Moram sempre lá: encaminhar como anexo, lida/não lida, categorias, imprimir, salvar .eml, abrir em nova janela e relatar phishing. Comando desligado em Configurações sai da barra e do "Mais".
- Busca: campo de 220 px em `--field`, sem borda em repouso; com o foco alarga para 340 px por cima da barra, sem empurrar os ícones. O funil dentro do campo abre escopo e filtros; "Salvar pesquisa" aparece ao lado quando há consulta.
- Tokens da casca, derivados por `color-mix` (valem nos 18 temas e no personalizado): `--line-soft` (fio entre partes da mesma superfície), `--field` (fundo de campo e de segmentado), `--accent-soft` (seleção em tom do destaque).

## Esperas
- Nenhuma espera fica sem retorno e nenhuma é texto solto ("Carregando…"): o lugar do conteúdo ganha fantasmas com a forma dele (`Skeletons.tsx`).
- O fantasma só aparece depois de ~150 ms: carga rápida não pisca. Pulso lento e único (1,4 s), sem brilho correndo.
- O que já se sabe aparece na hora: ao abrir um e-mail, assunto e remetente vêm da linha e só o corpo espera.
- Conversa no leitor: abaixo do título, "N mensagens · categoria" à esquerda e "Só o texto novo" à direita. As anteriores recolhidas são linhas com fio `--line-soft`, sem caixa, no eixo do título; a caixa fica para a anterior que a pessoa abriu. Anexos em chips acima do corpo.
- A espera já tem a forma final: numa conversa os outros cartões do fio entram junto, e nada muda de lugar quando o corpo chega.
- Trabalho sem fim conhecido (sincronizar, abrir): fio de 2 px em `--blue`.
- Lista vazia só se afirma com a resposta em mãos; durante a carga é espera.

## Movimento
- Serve para mostrar de onde a coisa veio, nunca de enfeite. Só `transform`, `opacity` e `clip-path` animam.
- Só anima o que veio de um toque do ponteiro. Teclado entra seco; "reduzir movimento" no sistema deixa só a opacidade.
- Durações: pressão 160 ms (`scale(0.97)`), voo do assunto até o título 220 ms, Escrever e conteúdo do leitor 240 ms, marcação do item ativo que desliza 360 ms (mola sem quique), cascata da lista 360 ms com 18 ms entre linhas, tema em círculo 520 ms.
- Curvas: `--ease-out` para entrar e sair, `--ease-drawer` nas folhas do celular. Nunca `ease-in`, nunca `transition: all`.
- View Transition só na troca de tema. No caminho quente (abrir e-mail, trocar de pasta) ela segura a tela nova: abrir e-mail ficou 2,3× mais lento no medidor.
- Toque: quem tem estado pressionado próprio (`:active`) desliga o retângulo azul do sistema; controle novo sem `:active` fica com o retângulo até ganhar o seu.
- Movimento nunca engole clique: durante o círculo do tema a página não recebe toque, então o clique encerra o círculo e segue para o que está embaixo.
- Mudou movimento ou espera: skill `verificar-ui-movimento` e `scripts/ui-bench.mjs` (nada piora mais de ~10%).

## Leitor (corpo da mensagem)

Vale para o corpo da mensagem (`ReaderPane`, `Bubbles`). Como provar: skill `verificar-ui-tipos-de-email`.

### Decisões

- **A2, texto puro:** links clicáveis; citação `>` atrás de "Mostrar citação"; trecho alinhado por espaços em monoespaçado com rolagem lateral própria; assinatura `-- ` discreta.
- **B2, foto no corpo:** fica no corpo, sem repetir como anexo; clique amplia; "Salvar imagem" no visualizador e no menu de contexto.
- **C2, convite:** cartão com dia e mês em destaque, título, horário local, local, organizador e "Adicionar ao calendário". Sem aceitar ou recusar.
- **D1, encaminhado como anexo:** a mensagem de dentro vem sempre aberta; o `.eml` segue nos anexos.
- **E1, `winmail.dat`:** faixa de aviso acima do corpo, com ou sem texto.

### Tokens

Só variáveis de `themes.css`: `--text`, `--strong`, `--muted`, `--line`, `--surface`, `--blue`, `--blue-bg`, `--red`, `--yellow-bg`; `--sa-*` para a área segura. Monoespaçada: `--mono`.

### Regras para o próximo bloco

- Texto do e-mail vira nós do React, nunca `innerHTML`. Link só `http`, `https` e `mailto`, por `openLink`.
- Nada do e-mail entra em `style` ou atributo sem validação. Botão que salva e abre arquivo confere a extensão: o nome vem do remetente.
- Alvo de toque de 44 px no celular; sem rolagem lateral na página; foco visível e alcançável por Tab.
- Movimento curto, só na entrada, respeitando `prefers-reduced-motion`; nada contínuo.
- Trabalho proporcional ao tamanho do e-mail, com teto de nós no DOM; recolhido continua no DOM para imprimir.
- Contraste AA em todos os temas. Cores lidas do CSS aceitam `#rgb` (o build minifica).
- Texto em pt-BR.
