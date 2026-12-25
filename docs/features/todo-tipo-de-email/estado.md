# Todo tipo de e-mail abre certo e rápido

- Objetivo: todo tipo de e-mail abre certo e bonito no leitor, e abrir um e-mail não espera baixar anexo
- Pronto quando: galeria de ~15 tipos de e-mail com print antes/depois no leitor (claro, escuro, celular) e teste com servidor IMAP falso provando que abrir baixa só o corpo
- Fora do escopo: funções novas, responder convite de reunião (aceitar/recusar), trocar IMAP pela Gmail API, decodificar `winmail.dat`
- Nível: 2 (pedido amplo; mexe no núcleo `mail-core`, no leitor e na estratégia de download)
- Etapa: 7 de 7 Entregar
- Próximo passo: QA no app instalado com e-mail real do Gmail (V9) · com você
- Branch e PR: renderização · PR #103, na `master` desde 25/12 (v0.1.58); velocidade · PR #102, na `master` desde 25/12 (v0.1.59)
- Protótipo: A2 (citação recolhida), B2 (foto só no corpo), C2 (cartão de convite), D1 (mensagem interna sempre aberta), E1 (faixa de aviso)
- Go: 24/12/2026 19:13 por Renan
- PROD: ainda não (merge na `master` publica release para todos; só com ok do Renan)
- Atualizado: 25/12/2026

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
| 24/12 | Tarefa 13 entra no PR 2 (corpos do fio em uma consulta) | nota de outra sessão do Renan, conferida no código: as bolhas chamam `open_message` uma a uma (`App.tsx`, efeito das bolhas), cada uma com `SELECT` e `FETCH` próprios; está dentro do objetivo de abrir rápido | IA |
| 24/12 | Pré-busca ampliada para as outras pastas | pedido dele ("amplia a pré-busca para as outras pastas também") | Renan |
| 24/12 | A ampliação vale para pastas já abertas no app, 100 corpos por pasta, sem Lixeira, Spam e Rascunhos | o app só lista uma pasta depois que ela é aberta; limite e exclusões evitam baixar a conta inteira do Gmail em segundo plano | IA |
| 24/12 | C12 rebaixa só a mensagem antiga que abria em branco | rebaixar convite com HTML ou encaminhado com texto tiraria de quem está sem conexão um corpo que já lia; essas antigas seguem sem cartão até serem baixadas de novo | IA |
| 24/12 | Rascunhos fica fora da pré-busca pelo nome da pasta (`Drafts`, `Rascunhos`, também sob `INBOX.` e `[Gmail]/`) | o app não guarda papel de Rascunhos, só Entrada, Enviados, Arquivo, Lixeira e Spam; é a mesma lista de nomes que ele já usa | IA |
| 24/12 | Fila de espera na sessão IMAP: quem trabalha em lotes cede a vez a quem está esperando | a trava do Rust não garante a vez; sem isso, soltar a sessão entre os lotes não deixava a sync nem a abertura de outro e-mail entrar | IA |
| 24/12 | A sync da Entrada (manual e periódica) também dispara a pré-busca, além do IDLE | o e-mail trazido por ela não espera o próximo ciclo para ter corpo | IA |
| 24/12 | A pré-busca ampliada só é publicada junto com o corpo leve (mesmo PR) | com a mensagem inteira, 100 a 200 e-mails por pasta trariam todos os anexos em segundo plano | IA |
| 24/12 | Assinatura digital só some da lista de anexos dentro de `multipart/signed` | um `.p7s` ou `.asc` anexado por uma pessoa é arquivo de verdade; esconder pelo tipo o tirava da lista e do encaminhamento | IA |
| 24/12 | A leitura da paleta do tema aceita cor curta (`#fff`) | no build de produção o CSS é minificado e o e-mail não recebia o tema no app instalado (claro padrão, preto); a galeria passa a ser tirada do build de produção | IA |
| 25/12 | Corpo leve sem cabeçalho marcador (`X-Posta-Omitted`): a parte não baixada fica numa tabela em memória | um remetente poderia escrever o cabeçalho e esconder conteúdo | IA |
| 25/12 | Mensagem de até 256 KiB vem inteira num pedido só; o tamanho (`RFC822.SIZE`) passa a ser gravado na sync (coluna `messages.size`) | a maioria dos e-mails é pequena e não vale duas idas ao servidor; banco antigo, sem o tamanho, faz um pedido de estrutura a mais por lote | IA |
| 25/12 | O esqueleto remontado é conferido contra a estrutura (número de partes, conteúdo das baixadas, tipo das omitidas); divergiu, a mensagem vem inteira | segurança antes de economia; servidor que remonta a mensagem (Exchange) pode devolver seções diferentes | IA |
| 25/12 | Mensagem interna acima de 1 MB fica só como `.eml`, sem abrir no leitor | trazer o corpo dela exigiria numeração de partes que varia entre servidores | IA |
| 25/12 | No corpo leve, tamanho de parte diferente do declarado não derruba para a mensagem inteira (só seção vazia, ou seção de uma linha com tamanho diferente) | Exchange declara tamanho estimado e o Gmail tem divergências conhecidas (de memória, não testado aqui); com igualdade exata o caminho leve não funcionaria justamente neles, em silêncio | IA |
| 25/12 | Salvar, arrastar e encaminhar anexo conferem nome e tipo contra a mensagem inteira (`extract_listed`) | a lista pode ter vindo da estrutura informada pelo servidor; se a posição não bater, vale o único anexo com o mesmo nome | IA |
| 25/12 | Queda do corpo leve para a mensagem inteira fica registrada no `posta.log` (conta, pasta, UID e motivo; nada do conteúdo) | é o jeito de saber, no app instalado, se um servidor real está recusando o caminho leve | IA |
| 25/12 | Fuso com nome do Windows (convite do Outlook) é convertido por uma tabela dos mais comuns; o desconhecido fica na hora de parede, com o nome ao lado | convite do Outlook quase sempre vem com `E. South America Standard Time`; mostrar esse nome cru era o que mais incomodava no cartão | IA |
| 25/12 | "Adicionar ao calendário" e "Salvar anexo" do aviso só aparecem para anexo com extensão `.ics` (ou `.dat`/`.tnef`/sem extensão, no aviso) | o botão salva e abre o arquivo com o programa padrão; a extensão não pode vir de qualquer nome do e-mail | IA |
| 25/12 | "Salvar imagem" grava pelo conteúdo (PNG, JPEG, GIF, WebP, BMP, AVIF, ICO), nunca SVG, até 8 MB, sem abrir | o nome que vem do e-mail não escolhe a extensão nem a pasta | IA |
| 25/12 | Responder leva a foto do corpo dentro da citação | a foto agora faz parte do corpo; é o comportamento dos outros clientes | IA |
| 24/12 | E1 (faixa) para formato não suportado | funciona com ou sem texto no corpo | IA |
| 24/12 | Com B2, a foto do corpo ganha "Salvar imagem" no menu de contexto e clique para ampliar | sem chip de anexo, precisa haver outro caminho para salvar | IA |
| 24/12 | Foto sem `cid:` acima de 2 MB não é embutida: vira anexo | o corpo vai em base64 no banco e no IPC; mesmo teto de `MAX_INLINE` | IA |
| 24/12 | Corpo leve por esqueleto MIME (cabeçalhos e partes do corpo de verdade, anexos vazios) passando pelo mesmo `parse` | um caminho só de interpretação; índice de anexo igual ao da mensagem inteira. Descartado: `BODY[]<0.N>` truncado (lista e índice de anexos divergem) | IA |
| 24/12 | Piso de zoom 0,5 no ajuste à largura; abaixo disso, rolagem lateral | tabela de 1100 px ficava em 0,32 no celular, ilegível | IA |
| 24/12 | Duas entregas: PR de renderização e PR de velocidade | temas diferentes; cada um se prova sozinho | IA |
| 24/12 | Gmail API descartada | reescreve o sync e exige verificação do Google; as causas achadas valem para todo IMAP | IA |

## Levantamento (24/12, antes de construir)
Galeria "antes": 23 `.eml` pelo parser real e pelo leitor em mock; tabela completa em `galeria-antes.md`, folhas em `prints/antes-*.png`.
Galeria final (25/12): pares antes e depois de 15 tipos em `prints/pares-<claro|escuro|celular>-N.png`, os dois lados do build de produção ("antes" = leitor e parser da v0.1.57; "depois" = esta branch), fuso de São Paulo.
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
PR 1, renderização (tarefas 1 a 7 e 12). PR 2, velocidade (8 a 11 e 13), em cima do núcleo do PR 1. Tela: a tarefa carrega `ui-regras` e a skill de design indicada antes da primeira edição de UI; a primeira tela nova cria o `DESIGN.md` com as decisões do protótipo.

| # | Tarefa | Depende de | Cenários (IDs da spec) | Modelo | Feita |
|---|---|---|---|---|---|
| 1 | Corpus no repo e galeria repetível: `crates/mail-core/tests/fixtures/tipos/*.eml`, teste que passa o corpus pelo `parse` e confere o resumo de cada item, `__postaCorpus` no mock, `scripts/galeria-email.mjs`, skill `verificar-ui-tipos-de-email`. Prova: teste do corpus e galeria igual à "antes" | — | base de todos | Sonnet | 25/12 |
| 2 | Núcleo, conteúdo que some: foto sem `cid:` entra no corpo na posição certa, todas as partes de texto, mensagem só-imagem, `cid:` não duplica como anexo, partes técnicas fora da lista de anexos. Prova: teste do corpus e galeria 05, 07, 08, 09, 14, 15, 16, 22 | 1 | C1, C2, C3, C7, C14 | Sonnet | 25/12 |
| 3 | Núcleo, extras: convite (`text/calendar` → campos), mensagem interna (`message/rfc822` → remetente, assunto, data, corpo), aviso de `winmail.dat`; coluna `extras`; rebaixar as já gravadas suspeitas. Prova: teste do corpus e teste de migração | 1 | C4, C5, C11, C12 | Sonnet | 25/12 |
| 4 | Leitor, texto puro (tela: emil-design-eng): links, citação recolhida, `format=flowed`, trecho alinhado em mono, assinatura discreta. Prova: galeria 01 e 02 nos 3 modos | 1 | C6 | Sonnet | 25/12 |
| 5 | Leitor, blocos novos (tela: emil-design-eng): cartão de convite, mensagem interna aberta, faixa de aviso, foto no corpo com ampliar e "Salvar imagem". Prova: galeria 07 a 13 e 23 nos 3 modos | 2, 3 | C1 a C5, C11 | Sonnet | 25/12 |
| 6 | Leitor, HTML: altura estável com `vh` e `height:100%`, mais de 30 000 px sem rolagem dupla, piso de zoom 0,5, Outlook no escuro sem cartão branco, fundo cinza claro mantém o cartão. Prova: galeria 03, 05, 17 a 20 e `ui-bench` | 1 | C8, C9, C10, C15, C16, C17 | Sonnet | 25/12 |
| 7 | Dependentes: responder, encaminhar, busca, "Só o texto novo", salvar e arrastar anexo com o corpus. Prova: testes existentes e passos de `verificar-anexos` e `verificar-ui-conversas` | 2, 3 | C13 | Sonnet | 25/12 |
| 8 | Servidor IMAP falso com seções MIME (`BODYSTRUCTURE` real, `BODY[n]`, `BODY[n.MIME]`, `BODY[HEADER]`) e contadores de bytes e comandos. Prova: teste lendo seções de um `.eml` do corpus | 1 | base de V1 a V7 | Sonnet | 25/12 |
| 9 | Corpo leve em `fill_bodies`: esqueleto MIME sem o conteúdo dos anexos; mensagem de até 256 KiB continua inteira. Prova: diferencial em todo o corpus (leve igual à inteira) e bytes baixados | 8 | V1, V2, V3, V7 | Opus | 25/12 |
| 10 | Pré-busca por lote e em todas as pastas já abertas: mais novos primeiro a cada lote, sem segurar a sessão `Cmd`; ordem pasta aberta, Entrada (200), Enviados, demais (100 cada); sem Lixeira, Spam e Rascunhos; a rodada mora no núcleo para ser testável. Prova: testes de concorrência e de ordem no servidor falso | 9 | V4, V5, V11, V12 | Sonnet | 25/12 |
| 11 | `SELECT` lembrado por sessão, repetindo se o servidor não conhecer o UID. Prova: contagem de comandos no servidor falso | 8 | V6 | Sonnet | 25/12 |
| 12 | Tela: casos pesados no `ui-bench` e comparação antes e depois das mudanças do leitor (vai no PR 1, que é quem mexe no leitor). Prova: mediana antes e depois na mesma sessão | 6 | V8 | Sonnet | 25/12 |
| 13 | Conversa em bolhas: baixar de uma vez os corpos que faltam no fio (núcleo `load_bodies`, comando no Tauri e uma chamada antes do laço em `App.tsx`). Prova: contagem de comandos no servidor falso | 9, 11 | V10 | Sonnet | 25/12 |

## Pendências e fora de escopo
- V8 com ressalva: no build de produção os dois casos pesados ficaram cerca de 35 ms (10%) mais lentos (HTML de 160 mil caracteres 331 → 369 ms, imagem de 1,5 MB 434 → 468 ms, CPU 4x). Inferência, não provada: o tema passou a ser aplicado de fato (antes a cor minificada o desligava).
- Resolvido em 25/12: o e-mail automático do Google Agenda fica recolhido abaixo do cartão. Continua à vista em reunião recorrente, convite atualizado, cancelado, encaminhado ou já gravado antes dessa versão. Falta conferir com convite real do Google.
- No celular, as colunas de texto alinhado (02) e a tabela larga (19) rolam na lateral sem indicar que rolam; a newsletter de largura fixa (03) fica reduzida.
- Arrastar anexo para fora do app não se prova no mock (plugin nativo); botão voltar do Android com a foto ampliada não foi testado; foco e Tab do visualizador só foram provados no Chromium.
- O CI do PR não roda os testes JS (`pnpm --filter client test`) nem `cargo test -p posta`; os dois passam na VM.
- Acima de 1000 blocos de texto puro, o resto sai como um bloco só; trecho acima de 100 mil caracteres fica sem links.
- Corpo leve provado só contra o servidor IMAP falso. Com conta real falta abrir e salvar um e-mail com anexo grande no Gmail e no Outlook/Exchange. Risco conhecido e não detectável pelo código: servidor que numera os anexos diferente entre as seções e a mensagem inteira faria "salvar" pegar outro arquivo.
- Tamanho de anexo na lista é estimado quando o corpo veio pelo caminho leve (exato em base64 comum; pode sair maior em `quoted-printable`).
- `.ics` enviado como `application/octet-stream` (sem tipo de calendário) não vira cartão de convite; fica como anexo.
- Responder ou encaminhar perde foto embutida em BMP, AVIF, ICO ou SVG: o editor (`richtext.ts`) só aceita PNG, JPEG, GIF e WebP.
- Rodapé de lista de discussão em parte de texto separada pode impedir o recolhimento da citação (o corpo agora junta todas as partes de texto); o efeito é mostrar tudo.
- Imagem de mensagem interna que não se desenha ou passa do teto de 8 MB só aparece abrindo o `.eml`.
- E-mail de texto com foto no meio chega como HTML montado pelo núcleo: os links desse texto não clicam e a citação não recolhe.
- Pré-busca em rede móvel (Android): a primeira rodada baixa o corpo de até 100 e-mails por pasta já visitada (200 na Entrada), sem distinguir Wi-Fi de dados móveis. Com o corpo leve é texto e HTML, sem anexo; mesmo assim pode somar dezenas de MB numa conta com muitas pastas.
- Pasta de Rascunhos com nome fora da lista conhecida entra na pré-busca como pasta comum.
- Pasta apagada e recriada por outro cliente antes de a sync perceber: um corpo pode ser gravado na mensagem errada até a sync seguinte (já era assim).
- Convite com HTML e encaminhado com texto que já estavam no cache continuam com a aparência antiga (sem cartão, sem mensagem interna). Só e-mail novo ou baixado de novo ganha o desenho novo.
- Convite só calendário e `winmail.dat` sem texto ficam com a prévia vazia na lista de mensagens.
- Na VM dá para conferir a compilação do app (`cargo check -p posta`) depois de instalar WebKitGTK pelo apt; o `scripts/cloud-setup.sh` não instala. Cuidado: pasta de build compartilhada entre worktrees reaproveita artefato velho do `mail-core`.
- Pasta nunca aberta no app não tem lista nem pré-busca: o primeiro clique nela ainda vai ao servidor. Sincronizar todas as pastas em segundo plano seria outra feature.
- Sessão `Read` ociosa que caiu paga conexão e login de novo na abertura seguinte (inferência, não medido): sem evidência, não entra.
- Tempo real no Gmail: não provado. O Renan pediu para seguir sem sessão local (24/12); a prova de velocidade fica no servidor IMAP falso e no QA dele no app instalado (V9).
- Mensagem já baixada com foto sem `cid:` perdida não tem como ser detectada no banco: só corrige ao ser rebaixada.
- No celular o app esconde a data do cabeçalho da mensagem (`.meta-date` abaixo de 720 px): fora desta feature.
- Trava única do token OAuth durante a renovação (`oauth_app.rs`): sem evidência de impacto; não entra.
- Chips de anexo abaixo de 44 px de toque no celular: fora desta feature.

## Retro
- `textBody.ts` e `TextBody.tsx` passaram em tudo no Linux (VM e job `front`) e quebraram o instalador do Windows: uma volta de CI. Renomeado; a armadilha está na `verificar-ui-tipos-de-email`.
- `code-review --fix` rodando em fork editou o checkout errado duas vezes (havia três worktrees do mesmo repositório): as mudanças foram revistas à mão. Erro repetido, vira proposta de trava no processo.
- O "antes" da galeria saiu primeiro do servidor de desenvolvimento e não fazia par com o "depois": refeito no build de produção. Comparação antes e depois sai sempre do build de produção, com fuso e idioma fixos.
- A revisão de qualidade do corpo leve passou a exigir o tamanho exato de cada parte, o que derrubaria servidor que declara tamanho estimado (Exchange): desfeito. Regra de servidor real precisa estar escrita no brief.
- Sem conta real na VM e sem os números da sessão local, a causa da lentidão no Gmail ficou como hipótese; a prova é o V9.
