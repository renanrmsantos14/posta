# Movimento e esperas

- Objetivo: no Posta de hoje, nenhuma espera fica sem retorno visual e as trocas de tela têm movimento que mostra de onde a coisa veio.
- Pronto quando: PR para a `master` com os cenários C1 a C15 provados no mock (prints e vídeo, desktop e celular) e o `ui-bench` sem piora acima de ~10% contra a `master`.
- Fora do escopo: redesenho visual (segue em protótipo, fatia própria), velocidade do núcleo (IMAP, sync), função nova, release.
- Nível: 2 (várias telas; primeira fatia de "Posta mais moderno")
- Etapa: 6 de 7 Revisar e verificar
- Próximo passo: segunda passada de simplificação, medição final, prints do depois e PR · sozinho
- Branch e PR: `claude/bold-mendel-np91g0` · ainda não
- Protótipo: camada de movimento aprovada no vídeo da rodada 3 ("Todas as cinco"); esperas vistas nas rodadas 1 a 3
- Go: 24/12/2026 23:03 por Renan (clique em "Go (Recomendado)" no card)
- PROD: ainda não (o merge na `master` publica release; só com o ok do Renan)
- Atualizado: 25/12/2026 01:22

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

## Tarefas e provas
Tarefas 1 a 3 mexem nos mesmos arquivos e saem em cadeia. Prova sempre no mock (`pnpm dev`), com `?lento=1200` nas esperas.

| # | Tarefa | Depende de | Cenários (IDs da spec) | Modelo | Feita |
|---|---|---|---|---|---|
| 1 | Esperas (tela: emil-design-eng): esqueletos de lista, leitor e Hoje na forma das telas de hoje, fio de sincronização, `loaded` no `useMessageList` (defeito do "Nada em Foco"), `?lento` no mock. Arquivos: `Skeletons.tsx` (novo), `styles.css`, `App.tsx`, `useMessageList.ts`, `ReaderPane.tsx`, `TodayPane.tsx`, `mock.ts`. Prova: prints das cinco esperas, desktop e celular, claro e escuro; console sem erro | — | C1, C2, C3, C4, C5 | Fable | |
| 2 | Movimento base (tela: emil-design-eng): `motion.ts` e `motion.css` sempre ligados: marcação que desliza, pressão, cascata da lista, entrada do conteúdo do leitor; nada por teclado; "reduzir movimento". Prova: câmera lenta de troca de pasta e de aba; execução por teclado e com movimento reduzido | 1 | C7, C10, C11, C12 | Fable | |
| 3 | Transições (tela: emil-design-eng): assunto que voa da linha ao título por FLIP (com painel, sem painel, celular), Escrever nascendo do ponto do clique, tema em círculo por View Transitions com queda limpa. Prova: câmera lenta de cada cena; execução com `startViewTransition` removido; `ui-bench` do subagente | 2 | C6, C8, C9, C13 | Fable | |
| 4 | Verificação: skill `verificar-ui-movimento` e linha no índice; `ui-bench` contra a `master`; prints em dois temas extras; vídeo de uso | 3 | C14, C15 | sessão principal | |
| 5 | Limpeza: nada do protótipo no diff (`src/proto/`, `?proto`, `?tom`, avatar de teste na lista) | 3 | — | sessão principal | |

## Ações críticas (só nível 3)
Nenhuma.

## Pendências e fora de escopo
- Redesenho visual: rodada de prints do e-mail comum em três linhas (Comandos, Colunas, Busca), aguardando escolha.
- C16: app instalado (Windows, Linux) e Android não se provam na nuvem; pedir sessão local antes do merge.
- Antiga: assinatura apagada no Escrever em tema escuro.

## Retro
-
