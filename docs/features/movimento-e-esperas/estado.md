# Movimento e esperas

- Objetivo: no Posta de hoje, nenhuma espera fica sem retorno visual e as trocas de tela têm movimento que mostra de onde a coisa veio.
- Pronto quando: PR para a `master` com os cenários C1 a C15 provados no mock (prints e vídeo, desktop e celular) e o `ui-bench` sem piora acima de ~10% contra a `master`.
- Fora do escopo: redesenho visual (segue em protótipo, fatia própria), velocidade do núcleo (IMAP, sync), função nova, release.
- Nível: 2 (várias telas; primeira fatia de "Posta mais moderno")
- Etapa: 7 de 7 Entregar
- Próximo passo: provar C16 no app instalado e no Android (sessão local) e, com isso, o `ok` do Renan para o merge · com você
- Branch e PR: `claude/bold-mendel-np91g0` · #105 (rascunho até o C16)
- Protótipo: camada de movimento aprovada no vídeo da rodada 3 ("Todas as cinco"); esperas vistas nas rodadas 1 a 3
- Go: 24/12/2026 23:03 por Renan (clique em "Go (Recomendado)" no card)
- PROD: ainda não (o merge na `master` publica release; só com o ok do Renan)
- Atualizado: 25/12/2026 12:05

## Decisões
| Data | Decisão | Por quê | Quem decidiu |
|---|---|---|---|
| 24/12/2026 | As cinco animações ficam: assunto que vira título, marcação que desliza, lista em cascata, Escrever nascendo do botão, tema em círculo | escolha no card depois do vídeo | Renan |
| 24/12/2026 | A estrutura da tela fica a de hoje (lateral, lista, leitor); os conceitos Fila, Bancada e Hoje primeiro foram recusados | "prefiro o email comum" | Renan |
| 24/12/2026 | Movimento e esperas saem agora, em PR próprio, no visual atual; o redesenho segue separado | card | Renan |
| 24/12/2026 | Tom do movimento: calmo, sem quique e sem desfoque | combina com "minimalista, consolidado"; foi o tom do vídeo aprovado | Claude (assumido) |
| 24/12/2026 | Movimento sempre ligado, sem opção nas Configurações; segue o "reduzir movimento" do sistema e nunca anima ação de teclado | menos superfície para manter | Claude (assumido) |
| 24/12/2026 | Subagentes desta feature rodam em Fable | pedido do Renan nesta tarefa | Renan |
| 24/12/2026 | Abrir e-mail, trocar de pasta e Escrever não usam View Transitions; o assunto voa por FLIP (medir, inverter, animar `transform`). View Transitions fica só na troca de tema | medido no protótipo com `ui-bench` (CPU 4x): abrir e-mail 86 → 199 ms e trocar de pasta 58 → 151 ms, porque a API segura o conteúdo novo até capturar a tela antiga | Claude |
| 25/12/2026 | Um clique durante o círculo do tema encerra o círculo e segue para o que está embaixo | a transição cobre a página por meio segundo e engolia o clique num outro tema (achado na verificação da área de temas) | Claude |
| 25/12/2026 | A `master` andou até a v0.1.60 (janelas separadas, tipos de e-mail, pré-busca) durante a feature: mesclada na branch, sem reescrever histórico; na janela separada de escrita o Escrever entra seco (na janela da mensagem ele continua nascendo do clique) | o PR estava em conflito; a janela inteira não "nasce do botão" | Claude |
| 25/12/2026 | Conversa à espera do corpo já mostra os outros cartões do fio e o botão de expandir; o retângulo de toque do sistema fica desligado em quem tem estado pressionado próprio | auditoria de UX (modo Fluxo): o remetente saltava 150 px e a data 48 px quando o corpo chegava; o retângulo azul aparecia por cima da pílula das abas. Com o fio sendo o mesmo nó antes e depois, o `data-waited` saiu | Claude |
| 25/12/2026 | Troca de pasta fica ~3 ms mais lenta com CPU 4× (+7%), aceita | dentro do limite de ~10%; a causa provável é a marcação `::before` da lateral e a correção custaria uma camada fixa por item | Claude |
| 25/12/2026 | Medição refeita contra a v0.1.60 depois da mescla: o medidor do projeto não acusa piora (de −11% a +6%); pelo clique real, abrir e-mail +5% e trocar de pasta +9% (≈8 ms com CPU 4×), aceitos | o clique real passa pelo caminho animado (deslize da marcação e cascata), que a base não tem; o limite é ~10% | Claude |
| 25/12/2026 | O defeito de produção das cores entra neste PR: toda cor lida do CSS passa por `cssHex` (o build encurta `#ffffff` para `#fff`). Dois sintomas, iguais na v0.1.57 e na v0.1.60: cor de destaque própria inválida no tema claro e no alto contraste, e "Personalizar" abrindo com superfície e texto forte pretos | escolha no card ("Junto no #105"); o segundo sintoma apareceu ao corrigir o primeiro, mesma causa | Renan (onde entra) · Claude (conserto) |

## Tarefas e provas
Tarefas 1 a 3 mexem nos mesmos arquivos e saem em cadeia. Prova sempre no mock (`pnpm dev`), com `?lento=1200` nas esperas.

| # | Tarefa | Depende de | Cenários (IDs da spec) | Modelo | Feita |
|---|---|---|---|---|---|
| 1 | Esperas (tela: emil-design-eng): esqueletos de lista, leitor e Hoje na forma das telas de hoje, fio de sincronização, `loaded` no `useMessageList` (defeito do "Nada em Foco"), `?lento` no mock. Arquivos: `Skeletons.tsx` (novo), `styles.css`, `App.tsx`, `useMessageList.ts`, `ReaderPane.tsx`, `TodayPane.tsx`, `mock.ts`. Prova: prints das cinco esperas, desktop e celular, claro e escuro; console sem erro | — | C1, C2, C3, C4, C5 | Fable | 24/12 |
| 2 | Movimento base (tela: emil-design-eng): `motion.ts` e `motion.css` sempre ligados: marcação que desliza, pressão, cascata da lista, entrada do conteúdo do leitor; nada por teclado; "reduzir movimento". Prova: câmera lenta de troca de pasta e de aba; execução por teclado e com movimento reduzido | 1 | C7, C10, C11, C12 | Fable | 24/12 |
| 3 | Transições (tela: emil-design-eng): assunto que voa da linha ao título por FLIP (com painel, sem painel, celular), Escrever nascendo do ponto do clique, tema em círculo por View Transitions com queda limpa. Prova: câmera lenta de cada cena; execução com `startViewTransition` removido; `ui-bench` do subagente | 2 | C6, C8, C9, C13 | Fable | 24/12 |
| 4 | Verificação: skill `verificar-ui-movimento` e linha no índice; `ui-bench` contra a `master`; prints em dois temas extras; vídeo de uso | 3 | C14, C15 | sessão principal | 25/12 |
| 5 | Limpeza: nada do protótipo no diff (`src/proto/`, `?proto`, `?tom`, avatar de teste na lista) | 3 | — | sessão principal | 24/12 |

## Ações críticas (só nível 3)
Nenhuma.

## Pendências e fora de escopo
- C16: app instalado (Windows, Linux) e Android não se provam na nuvem; sessão local antes do merge.
- Redesenho visual "Colunas": spec e plano prontos fora do repo, aguardando Go; fatia própria.
- Esqueleto reaproveitar as classes da linha real (`.row`, `.from`) em vez de CSS paralelo: muda o desenho (divisórias) e pede prints.
- Leitor tratar mensagem única como conversa de uma: elimina a segunda montagem do corpo; muda a estrutura do leitor, pede prova própria.
- Cascata decidida por linha ao montar (sem o render extra 700 ms depois da troca): mexe na lista virtualizada.
- Marcação da lateral como `::before` permanente (troca de pasta volta a ser só pintura): ganho de décimos de ms, custo de uma camada por item.
- Voltar de Hoje ou Rascunhos para a mesma pasta entra sem cascata: decisão de produto.
- Janela estreita com painel de leitura "Desligado": o Voltar pede dois toques (anterior a esta feature).
- Antiga: assinatura apagada no Escrever em tema escuro.
- Auditoria de UX, não corrigidos aqui:
  - Cabeçalho da lista muda de forma quando a lista chega (contadores de Foco/Outros e o botão Triagem dependem das linhas; no celular as abas descem de linha). No app o banco local responde em milissegundos, então pesa pouco fora do `?lento`; o conserto certo é lembrar os contadores da última carga e manter a Triagem no lugar.
  - Pasta vazia mostra linhas-fantasma até o servidor responder, em toda visita (a tela espera a sincronização antes de afirmar vazio, decisão anterior). Ideia: lembrar que a pasta estava vazia e mostrar o vazio com o fio de sincronização.
  - Avisos "Tema X aplicado" empilham por cima dos cartões de tema e recebem o clique (anterior; vale para qualquer aviso sobre conteúdo clicável).
  - Conversa em "Só o texto novo": a espera ainda mostra os cartões, e as bolhas entram quando o corpo chega.
- Achados da verificação das outras áreas, todos iguais na base (PR próprio):
  - Arrastar mensagem para pasta do usuário não move nem realça (`destOf` lê toda view com `|` como `papel|conta`); pelo menu "Mover para" funciona.
  - "Desfazer" devolve a linha uma posição acima quando há aba Foco/Outros (`takeOut` usa o índice da lista filtrada).
  - Descartar rascunho ~1,5 s depois de digitar: o salvamento automático dispara durante a saída e o rascunho volta.
  - Mock: id 1101 duplicado (duas linhas selecionadas, chave repetida no console).
- Janela separada da mensagem (veio da `master`, igual lá; PR próprio): arquivar ou excluir nela abre a vizinha e a marca como lida sem ninguém ver; J/K seleciona a vizinha e fecha a janela; Esc antes de o corpo chegar deixa a janela com a tela principal.
- Leitor, cosmético: em e-mail HTML o controle de zoom só entra com o corpo e empurra a data; sem a linha na lista (aberto pelo Hoje) o cabeçalho inteiro é fantasma até o corpo chegar.
- Roteiros com passo desatualizado (anteriores): `verificar-ui-pastas` (cabeçalho 34 + 41), `verificar-ui-produtividade` (sem passo da Triagem), `verificar-ui-imagens/check.cjs` (filtro de console e porta), e os que mandam subir servidor em caminho da máquina local.

## Retro
- O que travou: a medição. Cada `ui-bench` leva ~10 min nesta VM e o ruído entre rodadas chega a ±25%; skills de revisão subiram servidor no meio de uma medição e contaminaram os números. Regra para a próxima: nada de navegador nem skill em paralelo com medição, e medida focada com muitas amostras em vez de mais rodadas do medidor inteiro.
- O que a revisão pegou e o teste não: seis defeitos de comportamento (voo com painel desligado, cascata na aba já aberta, cabeçalho piscando em conversa lenta, clique duplo, "Desfazer" com cascata, clique engolido durante o círculo do tema). Todos viraram ponto do script `verificar-ui-movimento`, menos clique direito e clique duplo.
- O que a verificação das áreas vizinhas pegou: o clique engolido no tema só apareceu ao rodar o script de `verificar-ui-temas`, não o da própria feature. Rodar os scripts das áreas que dividem arquivo antes do PR vale o tempo.
- Revisão independente da mescla (só leitura) pegou o que os scripts não viam: por um desenho o leitor em espera mostrava os cartões da conversa anterior. Virou ponto do script com um observador de DOM, que vê o desenho que não chega a ser pintado.
- Uma rodada de medição sozinha enganou duas vezes (rolagem +19% e clique real +31%, que sumiram em rodadas intercaladas): só vale mediana de 3 ou mais rodadas alternando os dois lados.
- A base andou três versões enquanto a feature era construída e eu só vi ao abrir o PR: buscar a `master` antes de medir e antes de tirar os prints finais.
- Medida que enganou: o `ui-bench` clica pelo DOM, sem `pointerdown`, então mede o caminho seco. Para movimento, medir também com clique real do ponteiro.
