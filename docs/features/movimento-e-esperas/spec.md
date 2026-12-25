# Spec · Movimento e esperas

- Projeto: feature avulsa (primeira fatia de "Posta mais moderno"; o redesenho visual segue em protótipo, fora daqui)
- Objetivo: no Posta de hoje, nenhuma espera fica sem retorno visual e as trocas de tela têm movimento que mostra de onde a coisa veio.
- Fora do escopo: redesenho visual (cores, composição das áreas), velocidade do núcleo (IMAP, sync), função nova, release.

## Cenários de aceite
Uma linha por cenário. O ID nunca muda nem é reaproveitado; cenário que sai vira `retirado`.
Prova no mock do navegador (`pnpm dev`, porta 36480); `?lento=<ms>` atrasa lista, abertura e Hoje.

| ID | Cenário (ação → resultado) | Estado | Prova |
|---|---|---|---|
| C1 | Abrir o app com a lista lenta → linhas-fantasma na forma das linhas reais; carga abaixo de ~150 ms não pisca | pendente | — |
| C2 | Trocar de pasta, de aba (Foco/Outros) ou de conta com resposta lenta → esqueleto até a resposta; "Nada em Foco" só aparece se a resposta vier vazia (hoje aparece durante a carga) | pendente | — |
| C3 | Clicar num e-mail com abertura lenta → assunto e remetente (que a linha já sabe) aparecem na hora; só o corpo fica em espera, com fio de progresso, no lugar de "Abrindo…" | pendente | — |
| C4 | Abrir "Hoje" com o resumo lento → grupos-fantasma no lugar de "Carregando…" | pendente | — |
| C5 | Sincronizar → fio de progresso no topo da lista enquanto dura, além do ícone girando | pendente | — |
| C6 | Clicar numa linha (mouse ou toque) → o assunto sai da linha e vira o título do e-mail aberto; vale com painel de leitura, sem painel e no celular | pendente | — |
| C7 | Trocar de pasta na lateral, de aba Foco/Outros ou de seção nas Configurações → a marcação desliza até o item novo e a lista nova entra em cascata curta | pendente | — |
| C8 | Clicar em "Novo email" (ou no botão flutuante do celular) → a janela de escrever nasce do botão | pendente | — |
| C9 | Trocar de tema em Aparência → o tema novo abre em círculo a partir do clique | pendente | — |
| C10 | Pressionar botão, comando ou item da lateral → resposta de pressão (escala 0,97) | pendente | — |
| C11 | Fazer qualquer uma das ações acima pelo teclado (J/K, setas, Enter, Ctrl+N) → troca imediata, sem animação | pendente | — |
| C12 | Sistema com "reduzir movimento" → sem voo, deslize ou cascata; esqueletos sem pulsar | pendente | — |
| C13 | Navegador sem View Transitions → tudo funciona; só a troca de tema fica seca, sem erro no console | pendente | — |
| C14 | `scripts/ui-bench.mjs` contra a `master`, na mesma sessão → nenhuma medida piora mais de ~10% | pendente | — |
| C15 | Claro, escuro e dois temas extras → cápsula deslizante e esqueletos legíveis | pendente | — |
| C16 | App instalado (Tauri no Windows e no Linux, Android) → mesmos cenários | não provado | só na máquina e no aparelho do Renan |

Estados: `pendente` · `em andamento` · `passou` · `passou (local)` · `falhou` · `não provado` · `retirado`.
`passou` só com prova na superfície que ele usa (link do print, vídeo, PR ou saída). Código pronto sem essa prova é `em andamento`.

## Dados e schema
Nenhum. Só interface (`apps/client`); o `mail-core` não muda.

## Quem depende do que muda
- `App.tsx` (`select`, `openFolder`, `openComposer`, `pickTab`), `useMessageList.ts` (`loaded`), `ReaderPane.tsx`, `TodayPane.tsx`, `AppearanceSettings.tsx`, `styles.css`, `mock.ts`.
- Seleção e painel de leitura desligado: o `ui-bench` confere (C6, C14). Lista paginada e virtualizada: C1, C2, C14 (rolagem com 50 mil).
- Temas: C15. Atalhos e ações: C11.
- Skills de verificação que cobrem esses arquivos: `verificar-ui-desempenho`, `verificar-ui-lista-paginada`, `verificar-ui-acoes`, `verificar-ui-temas`, `verificar-ui-layout`; nova: `verificar-ui-movimento`.

## Irreversível
Nada. O merge na `master` publica release para todos: só com o ok do Renan.
