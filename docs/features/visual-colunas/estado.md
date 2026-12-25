# Visual Colunas

- Objetivo: a tela principal do Posta no desktop com a composição "Colunas" do protótipo escolhido: três colunas de altura inteira, cada uma com o seu cabeçalho.
- Pronto quando: PR para a `master` com os cenários V1 a V15, V17 e V18 provados no mock (prints em Claro, Escuro e dois temas; 1440, 1280 e 1024 px; os três modos do painel; celular sem regressão), skills de verificação atualizadas e `ui-bench` sem piora acima de ~10%.
- Fora do escopo: função nova, dado novo do núcleo (clipe de anexo na linha), redesenho do celular, de Configurações, Escrever e Triagem, release.
- Nível: 2 (várias telas; mexe na casca do app)
- Etapa: 7 de 7 Entregar
- Próximo passo: V16 (app instalado e Android) na máquina do Renan; merge só com o ok dele, depois do #105
- Branch e PR: `claude/visual-colunas`, criada da branch de movimento (`claude/bold-mendel-np91g0`, PR #105) · PR sobre ela no primeiro push com tela
- Protótipo: "2 Colunas" (`prints/prototipo-colunas.png`), escolhido em 24/12/2026 entre três prints do e-mail comum. Fonte das medidas em `prototipo/` (HTML e CSS estáticos, sem as fontes nem os ícones; sai do repositório no PR do visual)
- Go: 25/12/2026 11:57 por Renan (clique em "Go, nesta sessão" no card; branch nova autorizada no mesmo card)
- PROD: ainda não (o merge na `master` publica release; só com o ok do Renan)
- Atualizado: 25/12/2026 (verificação final feita; 2 achados corrigidos)

## Decisões
| Data | Decisão | Por quê | Quem decidiu |
|---|---|---|---|
| 24/12/2026 | A estrutura fica a do e-mail comum (lateral, lista, leitor); Fila, Bancada e Hoje primeiro recusados | "prefiro o email comum, igual o da UI atual" | Renan |
| 24/12/2026 | Linha "2 Colunas" entre Comandos, Colunas e Busca | escolha no card, depois dos prints | Renan |
| 24/12/2026 | Nenhuma função sai: painel Embaixo/Desligado, três densidades, barra configurável, escopo e filtros da busca, zoom e tela cheia continuam | redesenho não é corte de função | Claude (assumido) |
| 24/12/2026 | A linha de 4 linhas do protótipo vira a densidade Confortável e passa a ser o padrão de quem nunca escolheu densidade; quem já escolheu mantém | é a lista do print escolhido | Renan (card do Go: "Substitui para todos") |
| 24/12/2026 | O tema Claro passa aos neutros do protótipo; os outros 17 temas herdam só a estrutura | o print escolhido é neutro; tokens novos derivam por `color-mix` | Renan (card do Go: "Substitui para todos") |
| 24/12/2026 | Na linha, a conta aparece como nome em texto (como no protótipo); a listra colorida por conta sai | segue o print | Claude (assumido) |
| 24/12/2026 | Clipe de anexo na linha fica de fora | o resumo da mensagem não traz anexo; pede mudança no `mail-core` | Claude |
| 24/12/2026 | Celular mantém a estrutura de hoje | o protótipo é de desktop; mudar o celular é outra obra | Claude (assumido) |
| 25/12/2026 | Plano conferido contra a `master` v0.1.60: as decisões do corpo do leitor (A2 a E1, seção "Leitor" do `DESIGN.md`) e as janelas separadas ficam como estão; Colunas muda só a moldura (cabeçalho, meta, largura, fichas de anexo). Entraram V17 e V18 | a spec foi escrita contra a v0.1.57 e a base andou três versões | Claude |
| 25/12/2026 | A tela nova substitui a atual para todos; não vira opção em Aparência | um visual só para manter; a opção dobraria o CSS da casca e os testes | Renan (card do Go) |
| 25/12/2026 | Um PR só, com as 7 tarefas em commits que se provam sozinhos; nada vai para a `master` em partes | cada merge na `master` publica release, e redesenho pela metade não deve chegar a quem usa. Passa de 600 linhas por isso | Claude (dito no card do Go) |
| 25/12/2026 | O `mapa.md` (arquivo e linha) é da v0.1.57: a tarefa 1 começa refazendo o mapa das áreas que tocar | os números de linha mudaram com a mescla | Claude |
| 25/12/2026 | Mescla da master v0.1.61: "Ordenar por" vira ícone no cabeçalho da lista, antes da Triagem (no celular fica onde a master pôs); "Encaminhar como anexo" mora no "Mais" | cabe na linha de `--head` sem tirar espaço do título; a barra só de ícones tem três grupos fixos | Claude |
| 25/12/2026 | Tarefa 5: a listra de cor da conta fica (revê a decisão de 24/12) e a conta aparece também em texto, à direita do assunto | pedido da sessão principal; a listra é o que distingue contas de relance | sessão principal |
| 25/12/2026 | Tarefa 5: quatro linhas são remetente, assunto e duas de prévia; conta e categoria ficam na linha do assunto, como no protótipo | uma quinta linha só para a conta gastaria altura em toda mensagem | Claude |
| 25/12/2026 | Tarefa 5: Confortável passa de 78 para 92 px e é o padrão; Média (56) e Compacta (32) não mudam de altura; Confortável com "Prévia do texto" desligada vira a Média | sem a prévia sobrariam duas linhas vazias | Claude |
| 25/12/2026 | Tarefa 5: seleção arredondada em `--accent-soft` e fio suave valem para as três densidades do desktop | um jeito só de mostrar a linha aberta | Claude |
| 25/12/2026 | Tarefa 6: entregue a coluna de 720 px e o alinhamento (margem de 64 px que encolhe com o painel, barra no eixo, centro quando embaixo ou em tela cheia). As mensagens anteriores continuam em cartões, os anexos continuam em chips acima do corpo e a linha "N mensagens · categoria" não entrou | o brief da tarefa pediu só a coluna; o resto do V7 muda o desenho de peças que o `DESIGN.md` (Leitor) e as skills de anexos conferem, e pede decisão | Claude (a confirmar com Renan) |
| 25/12/2026 | Leitor: anteriores recolhidas em linha com fio e "N mensagens · categoria" entram; anexos continuam em chips acima do corpo | a prévia de anexo da v0.1.61 nasce do chip, e anexo no fim obriga a rolar e-mail longo | Renan (card "Só 1 e 2") |
| 25/12/2026 | Tarefa 6: tela cheia mantém a coluna larga (até 1020 px) e a janela separada mantém a largura da janela | quem abre em tela cheia ou em janela quer mais espaço para e-mails largos; é o comportamento de antes | Claude |
| 25/12/2026 | Tarefa 1: com o painel Embaixo ou Desligado o cabeçalho do leitor fica no topo da coluna da direita, acima da lista | a barra age sobre a seleção e a busca filtra a lista; no meio da tela (entre lista e leitor) ela ficaria longe das duas | Claude |
| 25/12/2026 | Tarefa 1: o que cabe na barra é contado no navegador (largura real), não por limiar de largura no CSS; sai pelo fim, na ordem do desenho | os limiares antigos ignoravam o tamanho da barra (Compacta, Grande) e a largura da coluna muda com os redimensionadores | Claude |
| 25/12/2026 | Tarefa 1: "Rótulos da barra" passa a ter duas opções (Só ícones, Com rótulos); "Automático" some e quem o tinha fica em Só ícones | a barra do desenho é só de ícones; "Automático" mostrava nomes conforme a largura da janela, que não existe mais numa coluna | Claude (assumido) |
| 25/12/2026 | Tarefa 1: no desktop o escopo da busca entra no menu do funil (seção "Buscar em") e o campo alarga de 220 para 340 px com o foco, por cima da barra | a etiqueta de escopo ao lado tirava até 170 px da barra; no celular nada muda | Claude (assumido) |
| 25/12/2026 | Tarefa 1: "Novo email" continua na barra (quadrado escuro, só ícone) até a tarefa 2 levá-lo ao cabeçalho da lista | sem ele o desktop ficaria sem botão de escrever neste commit | Claude |
| 25/12/2026 | Tarefa 2: "Novo email" deixa de ser item desligável da barra; o botão do cabeçalho da lista aparece sempre e quem o tinha desligado volta a vê-lo (o valor guardado é ignorado) | é a única entrada de escrever com o ponteiro no desktop; escondê-la deixaria só o Ctrl+N | Claude |
| 25/12/2026 | Tarefa 2: o rodapé global some também no celular; a versão fica no rodapé da gaveta e em Configurações › Atualizações | a versão solta no canto ficava por cima do rodapé novo da gaveta | Claude |
| 25/12/2026 | Tarefa 2: "Sincronizado às HH:MM" é a hora da última ida ao servidor sem erro (geral ou de uma pasta), guardada em `localStorage` (`posta.lastSync`); de outro dia mostra a data | o `mail-core` não muda e a hora tem de valer entre uma abertura e outra | Claude |
| 25/12/2026 | Tarefa 2: no trilho de 64 px a marca vira "R", o rodapé fica só com os dois ícones (a hora vai para a dica do Sincronizar) e o selo Offline vira ícone | não cabe texto em 64 px | Claude |
| 25/12/2026 | Tarefa 2: com o painel Embaixo ou Desligado o cabeçalho da lista fica logo abaixo do cabeçalho do leitor (segunda linha), não na mesma linha da marca | a lista ocupa a coluna da direita inteira, abaixo da barra de ações (decisão da tarefa 1) | Claude |
| 25/12/2026 | Tarefa 3: o Claro usa os neutros puros do `prototipo/style.css` (lateral `#f5f5f5`, texto `#262626`, fio `#e6e6e6`), não os neutros quentes do `base.css` | o print escolhido foi renderizado com o `style.css`, que redefine os tokens do kit; é o que a decisão de 24/12 chama de "neutros do protótipo" | Claude |
| 25/12/2026 | Tarefa 3: `--faint` do Claro fica em `#696969` (protótipo: `#6e6e6e`) e `--selected` é sólido `#ebebeb` | `#6e6e6e` sobre a seleção dá 4,2:1; o app usa `--selected` também como fundo opaco | Claude |
| 25/12/2026 | Tarefa 3: densidade da lateral vira altura do item (`--rail-h`): Compacta 26, Média 30, Confortável 36 px; rótulos e cabeçalhos de conta ficam em 26 px nas três | o desenho dá 30 px no padrão; as três opções continuam distinguíveis | Claude |
| 25/12/2026 | Tarefa 3: todo contador da lateral é texto em `--faint` (não lidas e total de rascunhos iguais); o canto do item continua `--r6` (protótipo: 8 px) | o desenho não distingue os dois; `--r6` é o que a preferência "Cantos" e o `verificar-ui-temas` medem | Claude |
| 25/12/2026 | Tarefa 3: a classe da marca passa de `.rail-head` a `.rail-top` | `.rail-head` já era do cabeçalho "Pastas" da árvore de pastas, que na tarefa 2 herdou 52 px de altura por engano | Claude |
| 25/12/2026 | Tarefa 4: com o painel Embaixo ou Desligado, título, ações, busca, Triagem e Novo email ficam numa linha só de 52 px (substitui a decisão da tarefa 1 de pôr o cabeçalho do leitor acima da lista) | a linha própria gastava 52 px e deixava as ações longe da mensagem | Renan (pela sessão principal) |
| 25/12/2026 | Tarefa 4: o cabeçalho da lista não ganha botão Filtro | hoje não existe filtro de lista fora da busca (o funil da busca insere termos na consulta); não se inventa filtro novo | Claude |
| 25/12/2026 | Tarefa 4: o subtítulo usa as mesmas contagens da lateral; pasta sem contagem conhecida (pasta do usuário em "todas as contas", categoria, busca, Hoje, Rascunhos, Agendados) mostra só o escopo | não há outra fonte de não lidas no cliente | Claude |
| 25/12/2026 | Tarefa 4: no celular o cabeçalho da lista fica como era (escopo acima do título grande, botão "Triagem" com texto, cápsula); a contagem não aparece lá | celular sem regressão (diferença de pixels só nas horas) | Claude |

## Tarefas e provas
Cada fatia é um commit que se prova sozinho no mock; saem em cadeia (mesmos arquivos). Tamanhos são estimativa do mapa.

| # | Tarefa | Depende de | Cenários (IDs da spec) | Modelo | Feita |
|---|---|---|---|---|---|
| 1 | Leitor com cabeçalho próprio (tela: emil-design-eng): barra só de ícones e busca no cabeçalho da coluna do leitor; some a faixa de comandos; cabeçalhos como linha nova da grade `.route`; tokens `--head`, `--field`, `--line-soft`, `--accent-soft`; seção "Casca" no `DESIGN.md` (que já existe); a janela separada da mensagem herda o cabeçalho novo. ~400 linhas. Prova: prints a 1440/1280/1024, nos três modos do painel e na janela separada; atalhos; "Mais" | PR de movimento | V5, V6, V8, V9, V17 | Fable | 25/12/2026 |
| 2 | Lateral com marca e rodapé; Novo email no cabeçalho da lista (tela: emil-design-eng): somem a faixa de cima e o rodapé no desktop; "Sincronizado às HH:MM" no cliente; `TopBar` fica só para o celular. ~350 linhas. Prova: prints desktop e celular; Configurações abrindo e voltando | 1 | V1, V2, V11, V12 | Fable | 25/12/2026 |
| 3 | Lateral nova e tema Claro neutro (tela: emil-design-eng): item de 30 px, rótulos, contadores, contas, trilho de 64 px; neutros do protótipo no tema Claro; miniaturas e prévia de Aparência. ~250 linhas. Prova: prints em 4 temas; script de contraste | 2 | V2, V10 | Fable | 25/12/2026 |
| 4 | Cabeçalho da lista e segmentado (tela: emil-design-eng): "N não lidas · escopo", Filtro e Triagem em ícone, Foco/Outros segmentado com a marcação que desliza. ~200 linhas. Prova: prints e câmera lenta da troca de aba | 2 | V3, V13 | Fable | 25/12/2026 |
| 5 | Linha de 4 linhas (tela: emil-design-eng): grade nova da linha em Confortável, seleção arredondada, conta em texto, grupos por data, esqueletos na altura nova; Hoje e Rascunhos sem regressão. ~350 linhas. Prova: prints nas três densidades; `ui-bench` (rolagem de 50 mil) | 4 | V4, V12, V14 | Fable | 25/12/2026 |
| 6 | Conversa e anexos (tela: emil-design-eng): coluna de 720 px, meta, anteriores em linha, mensagem aberta, fichas de anexo no fim; convite, encaminhado, aviso de `winmail.dat` e foto no corpo cabem na coluna sem mudar de desenho. ~400 linhas (anexos viram tarefa própria se passar de 600). Prova: prints da conversa de 4 mensagens e da galeria de tipos de e-mail; voo do título em câmera lenta | 1 | V7, V13, V18 | Fable | 25/12/2026 (coluna e alinhamento; ver decisões) |
| 7 | Verificação: skills `verificar-ui-*` afetadas atualizadas e rodadas, `ui-bench` contra a base, vídeo de uso, prints do antes e depois | 6 | V12, V14, V15, V17, V18 | sessão principal | |

## Ações críticas (só nível 3)
Nenhuma.

## Pendências e fora de escopo
- Clipe de anexo na linha da lista: pede `has_attachment` no resumo da mensagem (`mail-core`).
- Celular com a composição nova: fora desta feature.
- V16: app instalado e Android não se provam na nuvem; pedir sessão local antes do merge.
- Com ordenação diferente de Data, o subtítulo da lista corta com reticências ("27 não lidas · Todas as co…") na lista de 360 px.
- Já na base: a barra de seleção em lote não cabe na lista de 360 px ("N selecionadas" em duas linhas, último ícone entra no leitor) e Shift+clique seleciona o texto das linhas.
- Já na base, não comparado: a busca diz "5 resultados" e mostra 3 linhas (conversas agrupadas).
- Já na base: fixar uma mensagem duplica o grupo "Hoje" (aviso de chave repetida do React).

## Retro
-
