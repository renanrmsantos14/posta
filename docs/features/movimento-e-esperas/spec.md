# Spec · Movimento e esperas

- Projeto: feature avulsa (primeira fatia de "Posta mais moderno"; o redesenho visual segue em protótipo, fora daqui)
- Objetivo: no Posta de hoje, nenhuma espera fica sem retorno visual e as trocas de tela têm movimento que mostra de onde a coisa veio.
- Fora do escopo: redesenho visual (cores, composição das áreas), velocidade do núcleo (IMAP, sync), função nova, release.

## Cenários de aceite
Uma linha por cenário. O ID nunca muda nem é reaproveitado; cenário que sai vira `retirado`.
Prova no mock do navegador (`pnpm dev`, porta 36480); `?lento=<ms>` atrasa lista, abertura e Hoje.

| ID | Cenário (ação → resultado) | Estado | Prova |
|---|---|---|---|
| C1 | Abrir o app com a lista lenta → linhas-fantasma na forma das linhas reais; carga abaixo de ~150 ms não pisca | passou | script `verificar-ui-movimento` (lista lenta: fantasmas depois de ~150 ms; mock rápido: nenhum esqueleto aparece) |
| C2 | Trocar de pasta, de aba (Foco/Outros) ou de conta com resposta lenta → esqueleto até a resposta; "Nada em Foco" só aparece se a resposta vier vazia (hoje aparece durante a carga) | passou | script `verificar-ui-movimento` + `prints/depois-troca-de-pasta.png`; vídeo "rede lenta" |
| C3 | Clicar num e-mail com abertura lenta → assunto e remetente (que a linha já sabe) aparecem na hora; só o corpo fica em espera, com fio de progresso, no lugar de "Abrindo…" | passou | script `verificar-ui-movimento` (assunto e remetente na hora, corpo com fio) + `prints/depois-abrindo.png` e `depois-celular-abrindo.png` |
| C4 | Abrir "Hoje" com o resumo lento → grupos-fantasma no lugar de "Carregando…" | passou | `prints/depois-hoje-carregando.png` + conferência no navegador (2 grupos-fantasma, sem "Carregando") |
| C5 | Sincronizar → fio de progresso no topo da lista enquanto dura, além do ícone girando | passou | script `verificar-ui-movimento` (`.sync-wire` ao sincronizar) |
| C6 | Clicar numa linha (mouse ou toque) → o assunto sai da linha e vira o título do e-mail aberto; vale com painel de leitura, sem painel e no celular | passou | script `verificar-ui-movimento` (com painel e celular; painel desligado e clique duplo conferidos na revisão) + `prints/depois-voo-do-titulo.png`. A mensagem que já está na tela não voa de novo |
| C7 | Trocar de pasta na lateral, de aba Foco/Outros ou de seção nas Configurações → a marcação desliza até o item novo e a lista nova entra em cascata curta | passou | script `verificar-ui-movimento` (marcação da pasta e sublinhado de Foco/Outros deslizam; cascata só na troca) |
| C8 | Clicar em "Novo email" (ou no botão flutuante do celular) → a janela de escrever nasce do botão | passou | script `verificar-ui-movimento` (Escrever nasce do clique); celular no vídeo |
| C9 | Trocar de tema em Aparência → o tema novo abre em círculo a partir do clique | passou | script `verificar-ui-movimento` (círculo, `data-reveal` não fica preso, outro tema clicado com o círculo aberto vale) + `prints/depois-tema-em-circulo.png` |
| C10 | Pressionar botão, comando ou item da lateral → resposta de pressão (escala 0,97) | passou | conferência no navegador: `scale(0.97)` em comando, item da lateral e aba pressionados |
| C11 | Fazer qualquer uma das ações acima pelo teclado (J/K, setas, Enter, Ctrl+N) → troca imediata, sem animação | passou | script `verificar-ui-movimento` (J, Enter no Hoje, Ctrl+N; "Desfazer" volta seco) |
| C12 | Sistema com "reduzir movimento" → sem voo, deslize ou cascata; esqueletos sem pulsar | passou | script `verificar-ui-movimento` (sem voo, deslize, cascata nem círculo) + conferência no navegador (esqueleto sem animação rodando) |
| C13 | Navegador sem View Transitions → tudo funciona; só a troca de tema fica seca, sem erro no console | passou | script `verificar-ui-movimento` (sem `startViewTransition`: o voo continua, o tema troca seco, console limpo) |
| C14 | `scripts/ui-bench.mjs` contra a `master`, na mesma sessão → nenhuma medida piora mais de ~10% | passou | contra a v0.1.60, `ui-bench` 3 rodadas intercaladas × 7 (CPU 4×): boot +3%, abrir e-mail +4%, trocar de pasta −11%, busca −2%, Configurações 0%, Escrever −5%, rolagem de 50 mil +6% (pior quadro −7%), HTML de 160 mil −2%; clique real do ponteiro, 7 rodadas: abrir e-mail 111 → 117 ms (+5%), trocar de pasta 87 → 95 ms (+9%, no limite). Antes da mescla, contra a v0.1.57: abrir e-mail 0%, trocar de pasta +7% |
| C15 | Claro, escuro e dois temas extras → cápsula deslizante e esqueletos legíveis | passou | `prints/depois-temas.png` (Claro, Escuro, Sépia, Oceano, alto contraste) + `verificar-ui-temas` (contraste dos 18 temas e axe em 6) |
| C16 | App instalado (Tauri no Windows e no Linux, Android) → mesmos cenários | não provado | só na máquina e no aparelho do Renan |
| C17 | Build de produção, tema claro: escolher uma cor de destaque própria e clicar em "Personalizar" → o destaque sai válido e o rascunho do tema nasce com as cores do tema de base | passou | `verificar-ui-temas` no build de produção: 49 de 49 (na `master` v0.1.60, 2 falhas: `#c553NaN` e superfície `#000000`); `prints/antes-personalizar.png` e `prints/depois-personalizar.png` |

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
