# Spec · Todo tipo de e-mail abre certo e rápido

- Projeto: feature avulsa
- Objetivo: todo tipo de e-mail abre certo e bonito no leitor, e abrir um e-mail não espera baixar anexo
- Fora do escopo: funções novas, responder convite (aceitar/recusar), trocar IMAP pela Gmail API, decodificar `winmail.dat`, verificar assinatura S/MIME ou PGP

## Cenários de aceite
Uma linha por cenário. O ID nunca muda nem é reaproveitado; cenário que sai vira `retirado`.

Renderização (PR 1). Prova: galeria do corpus (`.eml` → parser real → leitor em mock), claro, escuro e celular. Estado de hoje em `galeria-antes.md` e `prints/antes-*.png`.

| ID | Cenário (ação → resultado) | Estado | Prova |
|---|---|---|---|
| C1 | Abrir e-mail HTML com foto no meio sem `cid:` (celular) → a foto aparece entre os textos, na ordem | pendente | — |
| C2 | Abrir e-mail de texto com foto no meio → texto, foto e o texto depois da foto aparecem | pendente | — |
| C3 | Abrir mensagem que é só uma imagem → a imagem aparece no corpo; clique amplia e o menu de contexto salva | pendente | — |
| C4 | Abrir convite de reunião (com HTML ou só calendário) → cartão com dia e mês em destaque, título, horário no fuso local, local e organizador; "Adicionar ao calendário" abre o `.ics`; sem anexo sem nome | pendente | — |
| C5 | Abrir e-mail com outro e-mail dentro (`message/rfc822`) → mensagem interna já aberta, com remetente, assunto, data e corpo; `.eml` continua salvável | pendente | — |
| C6 | Abrir e-mail de texto puro → links clicam, citação `>` recolhida atrás de "Mostrar citação", parágrafo `format=flowed` reflui, texto alinhado por espaços fica alinhado, assinatura discreta | pendente | — |
| C7 | Lista de anexos → só anexos de verdade (sem AMP, calendário já mostrado, `delivery-status`, `rfc822-headers`, `smime.p7s`) | pendente | — |
| C8 | Abrir HTML com mais de 30 000 px de altura → uma rolagem só, sem corte | pendente | — |
| C9 | Abrir HTML com `100vh` ou `height=100%` (hoje em branco ou crescendo até 30 000 px) → conteúdo visível na altura certa, estável | pendente | — |
| C10 | Abrir newsletter, transacional, Outlook/Word e resposta do Gmail → sem regressão contra a galeria "antes" nos três modos | pendente | — |
| C11 | Abrir mensagem só com `winmail.dat` → faixa de aviso em vez de corpo em branco; anexo salvável | pendente | — |
| C12 | Mensagem já baixada com corpo vazio, convite ou e-mail interno → é rebaixada e passa a abrir pelo caminho novo | pendente | — |
| C13 | Responder, encaminhar, buscar e "Só o texto novo" numa mensagem do corpus → continuam funcionando (texto citado, anexos e índice certos) | pendente | — |
| C14 | Abrir e-mail com imagem `cid:` (logo de assinatura do Outlook) → a imagem aparece no corpo e não se repete como anexo | pendente | — |
| C15 | Abrir resposta do Outlook/Word no tema escuro → texto nas cores do tema, sem cartão branco | pendente | — |
| C16 | Abrir transacional com fundo cinza claro e cartão branco → o desenho se mantém; no escuro o título fica legível | pendente | — |
| C17 | Abrir tabela de 1100 px no celular → não encolhe abaixo de zoom 0,5; o resto rola na lateral | pendente | — |

Velocidade (PR 2). Prova: testes com o servidor IMAP falso (`tests/imap_fake.rs`), contando comandos e bytes; medida de tela com `scripts/ui-bench.mjs`.

| ID | Cenário (ação → resultado) | Estado | Prova |
|---|---|---|---|
| V1 | Abrir e-mail sem corpo no cache com anexo de 10 MB → o corpo chega baixando menos de 5% dos bytes da mensagem | pendente | — |
| V2 | Corpo baixado pelo caminho leve → texto, HTML, imagens no corpo, extras e lista de anexos iguais aos da mensagem inteira, para todo o corpus (tamanho de anexo com tolerância de 1%) | pendente | — |
| V3 | Salvar anexo de mensagem aberta pelo caminho leve → arquivo com o conteúdo certo | pendente | — |
| V4 | E-mail novo chega pelo IDLE com pré-busca de antigos em curso → o corpo do novo é gravado antes dos antigos | pendente | — |
| V5 | Pré-busca em curso → sync, marcar e mover esperam no máximo um lote, não a rodada inteira | pendente | — |
| V6 | Abrir três mensagens seguidas da mesma pasta → um `SELECT` só | pendente | — |
| V7 | Pré-busca → não baixa anexo (bytes por mensagem limitados ao corpo) | pendente | — |
| V8 | Abrir e-mail pesado na tela (imagem embutida de 1,5 MB, HTML de 160 mil caracteres) → tempo no `ui-bench` não piora com as mudanças do leitor | pendente | — |
| V9 | Abrir e-mail do Gmail no app instalado → abre na hora (corpo já no banco) | pendente | — |

Estados: `pendente` · `em andamento` · `passou` · `passou (local)` · `falhou` · `não provado` · `retirado`.
`passou` só com prova na superfície que ele usa (app instalado, conta real). Na nuvem o teto é `passou (local)`; V9 depende do QA do Renan.

## Dados e schema
- Cache local `mail.sqlite` (recriável): coluna nova `messages.extras` (JSON), via `add_column`, sem mudar `user_version`. `NULL` = mensagem gravada antes desta versão.
- `attachments::Attachment` ganha `part` opcional (posição da parte em `msg.parts`), para a parte que não está em `msg.attachments()`. O JSON já gravado continua valendo.
- Nada no servidor muda: só leituras `BODY.PEEK`.

## Contratos entre as tarefas
- `MessageDetail.extras` (objeto; campo ausente = nada a mostrar):
  - `invite`: `{ summary, start, end, all_day, tzid, location, organizer_name, organizer_addr, attendees, method, attachment }`. `start` e `end` são a hora de parede do `.ics` (`AAAA-MM-DDTHH:MM:SS`; `end` pode ser `null`); `tzid` é `"UTC"`, o TZID do `.ics` ou `null` (hora flutuante); a tela converte para o fuso local. `attendees` é a contagem. `attachment` é o `index` do `.ics` na lista de anexos, ou `null`.
  - `inner`: lista de `{ from_name, from_addr, subject, date, body_text, body_html, attachment }`, uma por `message/rfc822`, na ordem. `date` em segundos Unix; `body_html` já com `cid:` embutido; `attachment` é o `index` do `.eml`.
  - `notice`: `"tnef"` quando o conteúdo só existe dentro de `winmail.dat`.
- Foto sem `cid:` no meio do corpo, até 2 MB (`MAX_INLINE`): entra em `body_html` como `<img src="data:…">` na posição da parte e sai da lista de anexos. Acima disso, vira anexo. Mensagem sem HTML com foto ganha `body_html` montado pelo núcleo (texto escapado em parágrafos e as imagens); `body_text` traz todas as partes de texto, na ordem.
- `format=flowed` é desfeito no núcleo: `body_text` já chega com os parágrafos reunidos.
- Lista de anexos: `index` continua sendo a posição em `msg.attachments()`. Somem da lista: imagem já mostrada no corpo (`cid:` ou embutida), `text/x-amp-html`, `message/delivery-status`, `text/rfc822-headers`, assinaturas (`application/pkcs7-signature`, `application/pgp-signature`) e o `text/calendar` sem nome quando há um `.ics` com nome. `text/calendar` sem nome que fica vira `convite.ics`; `message/rfc822` sem nome vira `<assunto>.eml`.
- Corpo leve (PR 2): o esqueleto preserva a árvore MIME, então `index` e `part` são os mesmos da mensagem inteira. Parte não baixada leva o cabeçalho `X-Posta-Omitted: <bytes>`; o `parse` usa esse tamanho e nunca embute essa parte.
- Ordem de merge: o PR 2 fica em cima do núcleo do PR 1 (o teste V2 compara o corpo leve com o parser novo). Entra primeiro o PR 1.

## Quem depende do que muda
- `imap_sync::parse` → `Store::insert_messages`/`set_body`, busca (FTS em `body_text`), prévia (`snippet`), `quotes::fresh_text` e bolhas (`bubbleText.ts`): C13.
- Lista e índice de anexos → salvar, arrastar, encaminhar (`attachments::extract`/`to_outgoing`), regras (`hasAttachment`): C13, V3.
- `fill_bodies` → abrir (`load_body`), pré-busca (`prefetch_bodies_on`), `android_sync.rs`: V1 a V7; Android não verificado na nuvem.
- `HtmlBody` → impressão, zoom, tema escuro, bloqueio de imagens remotas: C10.

## Irreversível
Nada. O cache é recriável e o merge só publica com ok do Renan.
