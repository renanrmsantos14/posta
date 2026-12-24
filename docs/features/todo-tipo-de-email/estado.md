# Todo tipo de e-mail abre certo e rápido

- Objetivo: todo tipo de e-mail abre certo e bonito no leitor, e abrir um e-mail não espera baixar anexo
- Pronto quando: galeria de ~15 tipos de e-mail com print antes/depois no leitor (claro, escuro, celular) e teste com servidor IMAP falso provando que abrir baixa só o corpo
- Fora do escopo: funções novas, responder convite de reunião (aceitar/recusar), trocar IMAP pela Gmail API, decodificar `winmail.dat`
- Nível: 2 (pedido amplo; mexe no núcleo `mail-core`, no leitor e na estratégia de download)
- Etapa: 5 de 7 Construir
- Próximo passo: tarefa 1 (corpus e galeria no repo), depois os dois PRs em paralelo · sozinho
- Branch e PR: renderização em claude/amazing-ritchie-9rwgcm, velocidade em claude/posta-velocidade (as duas da origin/master 063255a) · ainda não
- Protótipo: A2 (citação recolhida), B2 (foto só no corpo), C2 (cartão de convite), D1 (mensagem interna sempre aberta), E1 (faixa de aviso)
- Go: 24/12/2026 19:13 por Renan
- PROD: ainda não (merge na `master` publica release para todos; só com ok do Renan)
- Atualizado: 24/12/2026 19:13

## Decisões
| Data | Decisão | Por quê | Quem decidiu |
|---|---|---|---|
| 24/12 | Contrato confirmado (objetivo, pronto quando, fora do escopo acima) | card do alinhamento | Renan |
| 24/12 | Prioridade da renderização sai do levantamento, não de casos lembrados | resposta "não sei" à pergunta "quais abrem feios hoje" | Renan |
| 24/12 | Na velocidade, o alvo é qualquer e-mail, inclusive recente da Entrada | resposta "Qualquer um, até recente" | Renan |
| 24/12 | Seguir sem sessão local | pedido dele; tempo real no Gmail fica "não provado" até o QA no app instalado | Renan |
| 24/12 | Protótipo: A2, B2, C2, D1 | card das variações; B2 foi contra a recomendada (B1) | Renan |
| 24/12 | Dois PRs em paralelo; 2ª branch `claude/posta-velocidade` autorizada | card do Go | Renan |
| 24/12 | PR 2 em cima do núcleo do PR 1; entra primeiro o PR 1 | o teste que compara corpo leve e mensagem inteira precisa do parser novo; em paralelo, os dois PRs mexeriam na mesma função | IA |
| 24/12 | Tarefa 12 passa para o PR 1 | a galeria mediu a tela em 50 a 180 ms no mock: não há gargalo de tela a corrigir, só a garantir que o leitor novo não piora | IA |
| 24/12 | E1 (faixa) para formato não suportado | funciona com ou sem texto no corpo | IA |
| 24/12 | Com B2, a foto do corpo ganha "Salvar imagem" no menu de contexto e clique para ampliar | sem chip de anexo, precisa haver outro caminho para salvar | IA |
| 24/12 | Foto sem `cid:` acima de 2 MB não é embutida: vira anexo | o corpo vai em base64 no banco e no IPC; mesmo teto de `MAX_INLINE` | IA |
| 24/12 | Corpo leve por esqueleto MIME (cabeçalhos e partes do corpo de verdade, anexos vazios) passando pelo mesmo `parse` | um caminho só de interpretação; índice de anexo igual ao da mensagem inteira. Descartado: `BODY[]<0.N>` truncado (lista e índice de anexos divergem) | IA |
| 24/12 | Piso de zoom 0,5 no ajuste à largura; abaixo disso, rolagem lateral | tabela de 1100 px ficava em 0,32 no celular, ilegível | IA |
| 24/12 | Duas entregas: PR de renderização e PR de velocidade | temas diferentes; cada um se prova sozinho | IA |
| 24/12 | Gmail API descartada | reescreve o sync e exige verificação do Google; as causas achadas valem para todo IMAP | IA |

## Levantamento (24/12, antes de construir)
Galeria "antes": 23 `.eml` pelo parser real e pelo leitor em mock; tabela completa em `galeria-antes.md`, folhas em `prints/antes-*.png`.
- Conteúdo perdido: foto sem `cid:` no meio do corpo some (07); em texto puro, o texto depois da foto some junto (08).
- Em branco: só imagem (09), convite só calendário (11), `message/rfc822` sem texto antes (13), HTML com `min-height:100vh` e `height=100%` (18; só `100vh` cresce até 30 000 px), `winmail.dat` (23).
- Feio: texto puro sem link, sem reunir linhas e com colunas desalinhadas (01, 02); imagem `cid:` aparece no corpo e de novo como anexo (05, 22: `attachments::list` recebe o HTML já com `data:`); Outlook no escuro vira cartão branco (`keepsOwnColors` casa `url(#default#VML)`); transacional com fundo `#f4f4f4` perde o cartão e o título apaga no escuro (20); tabela larga em zoom 0,32 no celular (19); HTML acima de 30 000 px com rolagem dupla (17); chips fantasma "anexo-N" (10, 14, 16) e `smime.p7s` (15).
- Sem defeito: newsletter com tema escuro (04), resposta do Gmail (06), encaminhado como anexo com texto (12), HTML simples (21).

Caminho de abrir (fato no código; impacto não medido):
- `fill_bodies` baixa `BODY.PEEK[]` (mensagem inteira, anexos juntos), ao abrir e na pré-busca.
- A sync traz só 8 KiB por mensagem (`PREVIEW_BYTES`): quase todo e-mail HTML chega sem corpo e depende da pré-busca.
- `prefetch_inbox` não roda se já há uma pré-busca da conta em curso, e cada rodada pega "os 200 mais novos sem corpo", descendo no histórico. Hipótese para "até recente demora" (não confirmada): em caixa grande a pré-busca vive ocupada com e-mail antigo e anexo, o e-mail novo fica sem corpo e abrir cai no caminho lento (reconectar, `SELECT`, mensagem inteira).
- Enquanto a pré-busca segura a sessão `Cmd`, a sync disparada pelo IDLE espera: e-mail novo também demora a aparecer na lista.
- `load_body_on` e `prefetch_bodies_on` fazem `SELECT` a cada chamada.
- Tela (mock, sem IPC): texto 48 a 58 ms, HTML 80 a 113 ms, HTML de 1,8 MB com imagem embutida 164 a 184 ms.

## Tarefas e provas
PR 1, renderização (tarefas 1 a 7 e 12). PR 2, velocidade (8 a 11), em cima do núcleo do PR 1. Tela: a tarefa carrega `ui-regras` e a skill de design indicada antes da primeira edição de UI; a primeira tela nova cria o `DESIGN.md` com as decisões do protótipo.

| # | Tarefa | Depende de | Cenários (IDs da spec) | Modelo | Feita |
|---|---|---|---|---|---|
| 1 | Corpus no repo e galeria repetível: `crates/mail-core/tests/fixtures/tipos/*.eml`, teste que passa o corpus pelo `parse` e confere o resumo de cada item, `__postaCorpus` no mock, `scripts/galeria-email.mjs`, skill `verificar-ui-tipos-de-email`. Prova: teste do corpus e galeria igual à "antes" | — | base de todos | Sonnet | |
| 2 | Núcleo, conteúdo que some: foto sem `cid:` entra no corpo na posição certa, todas as partes de texto, mensagem só-imagem, `cid:` não duplica como anexo, partes técnicas fora da lista de anexos. Prova: teste do corpus e galeria 05, 07, 08, 09, 14, 15, 16, 22 | 1 | C1, C2, C3, C7, C14 | Sonnet | |
| 3 | Núcleo, extras: convite (`text/calendar` → campos), mensagem interna (`message/rfc822` → remetente, assunto, data, corpo), aviso de `winmail.dat`; coluna `extras`; rebaixar as já gravadas suspeitas. Prova: teste do corpus e teste de migração | 1 | C4, C5, C11, C12 | Sonnet | |
| 4 | Leitor, texto puro (tela: emil-design-eng): links, citação recolhida, `format=flowed`, trecho alinhado em mono, assinatura discreta. Prova: galeria 01 e 02 nos 3 modos | 1 | C6 | Sonnet | |
| 5 | Leitor, blocos novos (tela: emil-design-eng): cartão de convite, mensagem interna aberta, faixa de aviso, foto no corpo com ampliar e "Salvar imagem". Prova: galeria 07 a 13 e 23 nos 3 modos | 2, 3 | C1 a C5, C11 | Sonnet | |
| 6 | Leitor, HTML: altura estável com `vh` e `height:100%`, mais de 30 000 px sem rolagem dupla, piso de zoom 0,5, Outlook no escuro sem cartão branco, fundo cinza claro mantém o cartão. Prova: galeria 03, 05, 17 a 20 e `ui-bench` | 1 | C8, C9, C10, C15, C16, C17 | Sonnet | |
| 7 | Dependentes: responder, encaminhar, busca, "Só o texto novo", salvar e arrastar anexo com o corpus. Prova: testes existentes e passos de `verificar-anexos` e `verificar-ui-conversas` | 2, 3 | C13 | Sonnet | |
| 8 | Servidor IMAP falso com seções MIME (`BODYSTRUCTURE` real, `BODY[n]`, `BODY[n.MIME]`, `BODY[HEADER]`) e contadores de bytes e comandos. Prova: teste lendo seções de um `.eml` do corpus | 1 | base de V1 a V7 | Sonnet | |
| 9 | Corpo leve em `fill_bodies`: esqueleto MIME sem o conteúdo dos anexos; mensagem de até 256 KiB continua inteira. Prova: diferencial em todo o corpus (leve igual à inteira) e bytes baixados | 8 | V1, V2, V3, V7 | Opus | |
| 10 | Pré-busca por lote: mais novos primeiro a cada lote, sem segurar a sessão `Cmd`; e-mail novo ganha corpo logo depois da sync. Prova: testes de concorrência no Hub | 9 | V4, V5 | Sonnet | |
| 11 | `SELECT` lembrado por sessão, repetindo se o servidor não conhecer o UID. Prova: contagem de comandos no servidor falso | 8 | V6 | Sonnet | |
| 12 | Tela: casos pesados no `ui-bench` e comparação antes e depois das mudanças do leitor (vai no PR 1, que é quem mexe no leitor). Prova: mediana antes e depois na mesma sessão | 6 | V8 | Sonnet | |

## Pendências e fora de escopo
- Tempo real no Gmail: não provado. O Renan pediu para seguir sem sessão local (24/12); a prova de velocidade fica no servidor IMAP falso e no QA dele no app instalado (V9).
- Mensagem já baixada com foto sem `cid:` perdida não tem como ser detectada no banco: só corrige ao ser rebaixada.
- No celular o app esconde a data do cabeçalho da mensagem (`.meta-date` abaixo de 720 px): fora desta feature.
- Trava única do token OAuth durante a renovação (`oauth_app.rs`): sem evidência de impacto; não entra.
- Chips de anexo abaixo de 44 px de toque no celular: fora desta feature.

## Retro
-
