# Conversa sem repetição

- Nível: 2 (núcleo + UI + coluna nova no cache SQLite local; sem dado real em risco: o cache é recriável)
- Etapa: 7 de 7 Entrega (PR #83 mergeado em 30/11; v0.1.48 saiu sem Windows)
- Próximo passo: merge da correção do build do Windows (`bubbles.ts` → `bubbleText.ts`) e conferir `latest.json` com `windows-x86_64-nsis` · sozinho
- Branch e PR: t3/conversa-sem-repeticao (base origin/master) · PR #83 em rascunho (https://github.com/renanrmsantos14/posta/pull/83)
- Protótipo: sem protótipo (segue o visual do fio dobrável atual)
- Go: 30/11/2026 01:02, delegado pela thread orquestradora (ideia escolhida pelo Renan, trabalho autônomo de madrugada; PR só em rascunho)
- PROD: o merge na `master` publica o release; autorizado pelo Renan em 30/11 ("pode fazer merge e PR")
- Atualizado: 30/11/2026 08:05

## Decisões
| Data | Decisão | Por quê | Quem decidiu |
|---|---|---|---|
| 30/11 | Corte por mensagem no `mail-core` (`quotes.rs`), sobre a parte texto; o HTML só decide quando a mensagem não tem parte texto | a parte texto preserva os `>` e mostra resposta intercalada; o `html_to_text` apaga os `>` | IA |
| 30/11 | Resultado gravado em `messages.fresh` + `fresh_rev` (versão do algoritmo), calculado na 1ª abertura com corpo; `set_body` invalida | não reprocessa; não pesa no sync inicial (só mensagens abertas); subir `CUT_REV` recalcula | IA |
| 30/11 | Na dúvida não corta: resposta intercalada, encaminhamento (assunto Fwd/ENC ou marcador), 1 linha `>` solta, corte que sobraria vazio | regra do pedido: nunca apagar texto novo | IA |
| 30/11 | Assinatura repetida detectada na UI, por conversa (sufixo comum de 2+ linhas entre mensagens do mesmo remetente) | depende das outras mensagens do fio; a UI já tem os corpos; evita comando Tauri novo | IA |
| 30/11 | Interruptor por conversa no cabeçalho do fio, padrão desligado (visualização atual); vale durante a sessão | pedido: padrão = visualização atual. Lembrar entre sessões fica como pendência | IA |
| 30/11 | Encaminhamentos ficam inteiros | o conteúdo encaminhado é novo para quem lê | IA |
| 30/11 | Bolhas em texto puro; o HTML original segue no interruptor desligado | a bolha mostra o `fresh` (texto); renderizar HTML cortado arriscaria layout quebrado | IA |
| 30/11 | Bolhas mantêm os chips de anexo e o aviso de remetente suspeito | não perder função de segurança nem anexos ao ligar a visualização | IA |
| 30/11 | PR não sobe `version.json` | o `release.yml` sobe o PATCH em cada merge na `master`; subir no PR pularia versão e conflitaria com as outras threads. Versão atual: v0.1.46 · 27/11/2026 18:02 | IA |
| 30/11 | Bolhas para todos os casos: imagem embutida nova aparece na bolha (clique amplia); a citada e o logo repetido ficam de fora | pedido do Renan: "funcione para todos os casos, anexo, imagem, texto mais extenso" | Renan (pedido) + IA (regras) |
| 30/11 | Logo = mesma imagem `data:` com menos de 40 mil caracteres, repetida pelo mesmo remetente fora da citação em 2+ mensagens | foto grande repetida não pode sumir; logo de quem escreveu uma vez só ainda aparece (achado aceito) | IA |
| 30/11 | Imagem remota e anexo de imagem não viram miniatura na bolha; o anexo de imagem ganha ícone próprio no chip | miniatura de anexo exige comando nativo novo; imagem remota segue a regra de privacidade do "Ver original" | IA |
| 30/11 | Texto com mais de 14 linhas fica cortado com "Ler tudo"; links e e-mails clicáveis; marcadores `[image: …]` saem | texto extenso não domina a conversa; o marcador repete a imagem já mostrada | IA |
| 30/11 | "Ver original" desliga as bolhas e abre a mensagem na conversa completa, rolando até ela | o HTML formatado já existe no fio; não duplicar renderização | IA |
| 30/11 | Assinatura: não endurecer a heurística (achado do code-review: um fim de conteúdo repetido pelo mesmo remetente pode ser recolhido) | endurecer quebraria "Valeu,/Abraço," antes da assinatura; o texto recolhido continua a um clique ("Ver assinatura") | IA |

## Tarefas e provas
| # | Tarefa | Depende de | Cenário (ação → resultado) | Prova | Nível | Resultado |
|---|---|---|---|---|---|---|
| 1 | `quotes.rs` + corpus | — | 27 casos fictícios pt/en (Gmail, Outlook, Apple, Thunderbird; texto e HTML), 14 que NÃO podem cortar, mais o mock da UI | `cargo test -p mail-core --test quotes_corpus` 27/27; suíte 254 verdes | 4 | passou |
| 2 | Cache no `store.rs` | 1 | abrir grava `fresh`/`fresh_rev`; 2ª abertura lê do banco; `set_body` invalida; só-cabeçalho não calcula | testes `corte_de_citacao_*`, `so_cabecalho_*`; suíte toda verde | 4 | passou |
| 3 | Bolhas + interruptor na UI | 2 | fio de cotação com 8 respostas → bolhas só com o texto novo; "ver citação" mostra o original | vite (modo mock) + playwright: 8 bolhas, 4 minhas, intercalada inteira, desligar volta ao fio, outra conversa começa desligada, console limpo; altura do leitor 7979 px → 1616 px; prints em `prints/`; `pnpm --filter client test` 21/21 | 4 (dev server, dados fictícios) | passou |

| 4 | Bolhas para anexo, imagem e texto longo | 3 | fio fictício "Vistoria do apartamento 52" (foto, texto longo com link, 3 anexos, resposta só com anexo) → foto só na 1ª bolha, "Ler tudo"/"Mostrar menos", chips com ícone, "Ver original" rola até a mensagem | vite (mock) + playwright 17/17; cotação ainda com 8 bolhas; `bubbleText.test.mjs` 13/13; cargo 254/254; tsc limpo; prints `prints/bolhas2-*.png` | 4 (dev server, dados fictícios) | passou |

## Pendências e fora de escopo
- Logo de assinatura de quem escreve uma vez só aparece como imagem (heurística precisa de 2 mensagens).
- "Ver original" rola antes de os iframes acima medirem a altura: com mensagens abertas acima, o alvo pode descer um pouco.
- Detectar imagem nova no núcleo (`fresh_html`) em vez da UI.
- Lembrar o interruptor entre sessões / opção global em Configurações.
- `Store::get` também calcula o corte nas buscas por assunto de `lib.rs` (custo baixo; fora do escopo).
- Reflexo de "lida" das mensagens do fio fora dos `members` da linha só por typecheck (o mock tem todas lidas).
- Data das bolhas só com o dia (como o fio dobrável); a hora fica no `title`.
- `src-tauri` não muda (o `MessageDetail` passa direto), mas não compila neste host: o app Tauri real não foi provado.

## UX (ux-audit Rápido, 30/11)
Veredito: aprovado com ressalvas. Console 0 erros; 1280x800 e 390x844 sem rolagem horizontal; botões com `aria-pressed`/`aria-expanded`.
1. Várias bolhas do mesmo dia mostram só "24 de nov" (hora no `title`); segue o padrão do fio dobrável. Correção futura: dia + hora nas bolhas.
2. Interruptor não persiste entre sessões (decisão registrada).
3. Bolha em carregamento mostra o snippet sem indicador; troca rápida no mock, não medida com IMAP real.

## Retro
- O code-review high achou 7 pontos, 5 corrigidos (texto colado antes do blockquote sumia; lida não refletida; falha do cache derrubava a abertura; carga duplicada; chip de anexo sem `disabled`). Corpus fictício ganhou o caso do texto colado.
- 2ª rodada (bolhas para todos os casos): /simplify em 3 passadas (openLink único, memo, Map do logo, corte sem regex gulosa), code-review high achou 7 e corrigiu 5 (bolhas sem corpo ao trocar a mensagem no mesmo fio; texto curto esmaecido; imagem só citada aparecia como nova; parêntese em link; `data-src`).
- Um `str.replace` com trecho vazio em Python multiplicou o App.tsx (1,6 mi de linhas); recuperado sem perda. Trava: conferir `assert old in s and old` antes de substituir.
- Gerar o mock por script com datas fixas evitou citações com datas incoerentes.

## Armadilha: nome de arquivo só com maiúscula diferente (30/11/2026 08:26)
- `Bubbles.tsx` e `bubbles.ts` são o mesmo arquivo no Windows: o build do Windows do release v0.1.48 falhou (TS1261) e o `latest.json` saiu só com Linux, então o v0.1.47 no Windows mostrava "None of the fallback platforms … were found". Corrigido renomeando para `bubbleText.ts`. Antes de criar arquivo, confira `git ls-files | awk '{print tolower($0)}' | sort | uniq -d` vazio.
