# Radar de boletos

- Nível: 2 (tabela local nova no SQLite, integração com o RenanCash por adaptador, faixa nova na UI; nada em PROD, nenhum dado real alterado)
- Etapa: 6 de 7 Entregar (PR em rascunho)
- Próximo passo: QA do PR em rascunho e decisão de merge · com o Renan
- Branch e PR: `t3/radar-boletos-email` · ainda não
- Protótipo: sem protótipo (faixa no padrão visual de `result-meta`/`today`; Renan dormindo, decisão registrada)
- Go: 30/11/2026 00:53 delegado pela thread orquestradora ("trabalhe sozinho até entregar"; Renan dormindo). Limites do brief: PR só em rascunho, sem merge/release, sem chamar o Worker real do RenanCash
- PROD: ainda não (merge na `master` publica release; não farei merge)
- Atualizado: 30/11/2026 05:22

## Decisões
| Data | Decisão | Por quê | Quem decidiu |
|---|---|---|---|
| 30/11 | Só vira conta o que tem código validado: linha digitável (47 bancária / 48 arrecadação, DVs conferidos) ou Pix copia e cola (CRC16 conferido) | precisão acima de cobertura: conta falsa na faixa é pior que conta perdida | IA |
| 30/11 | Detecção no `parse` da mensagem (corpo + PDFs anexados), gravada junto com a mensagem; mensagens já no banco são varridas uma vez (só o texto) | o anexo só existe na hora do download; não guardamos anexos | IA |
| 30/11 | Tabela `contas_detectadas` fora do cache (sobrevive à recriação do esquema), única por (conta, código) | mesmo boleto em dois e-mails (lembrete) aparece uma vez; pago/ignorado não volta | IA |
| 30/11 | Não detecta em Lixeira, Spam, Enviados nem mensagens minhas | boleto falso costuma cair no spam; reduz golpe | IA |
| 30/11 | "Esta semana" = vencidas em aberto + vencimento até hoje+7 dias + sem vencimento detectadas nos últimos 7 dias; o resto fica em "Depois" | o título promete o que precisa de atenção agora | IA |
| 30/11 | Extrator de PDF próprio e mínimo (flate2, já no lockfile): texto de `Tj/TJ` + mapas `ToUnicode` | sem dependência nova pesada nem instalação; PDF escaneado (imagem) fica de fora | IA |
| 30/11 | RenanCash por trait `CashSink`; só a implementação simulada existe e a UI diz "simulado" | brief proíbe chamar o Worker real | IA (brief) |
| 30/11 | Versão de build não muda no PR: o release do CI sobe o PATCH no merge | convenção do projeto (commits "Lança v0.1.x") | IA |
| 30/11 | Mensagens já no banco são varridas na migração do esquema (uma vez, quando `contas_detectadas` está vazia), não a cada abertura | custo só na atualização do app; sem chave extra em settings | IA (code-review) |
| 30/11 | Conta cujo e-mail foi movido para Spam/Lixeira some da faixa; volta se o e-mail voltar. O estado (pago/ignorado) não muda | mover para o spam é o jeito natural de dizer "isso é golpe" | IA |
| 30/11 | PDF anexado acima de 4 MB não é lido; CMap com teto de entradas | boleto tem dezenas de KB; protege contra PDF malicioso que trava o sync | IA (code-review) |
| 30/11 | Texto da faixa quebra em até 2 linhas, com espaço não separável em "3 contas" | na coluna estreita a reticência cortava justo a contagem | IA (ux-audit) |

## Tarefas e provas
| # | Tarefa | Depende de | Cenário (ação → resultado) | Prova | Nível | Resultado |
|---|---|---|---|---|---|---|
| 1 | Validar linha digitável e Pix | — | 47/48 dígitos com DV certo → conta; DV errado → nada; Pix com CRC errado → nada | `cargo test -p mail-core --lib radar` | 1 (teste) | ok |
| 2 | Extrair vencimento, valor e beneficiário | 1 | fator de vencimento (ciclo 2025), "Vencimento: 05/12/2026", "R$ 1.234,56" → campos certos | idem | 1 | ok |
| 3 | Texto de PDF | — | PDF real do Chromium e do LibreOffice com boleto → linha achada; CMap malicioso → não trava | `tests/fixtures/radar/` | 1 | ok |
| 4 | Tabela `contas_detectadas` e estados | 1–3 | mesmo código em 2 e-mails → 1 conta; pago/ignorado não volta; spam → some | `radar::db` tests | 1 | ok |
| 5 | Detecção no sync e backfill | 4 | `parse` grava a conta; migração varre o que já está no banco | testes de `store` + migração de 30 mil mensagens | 1 | ok |
| 6 | RenanCash por adaptador simulado | 4 | "Para o RenanCash" → `sim-…`, selo "simulado"; nada sai da máquina | `envio_ao_caixa_fica_registrado` + UI | 1 e 3 | ok |
| 7 | Faixa na Entrada e ações | 4–6 | fechada mostra "A pagar esta semana: 3 contas · R$ 1.284,90"; Copiar/Pago+Desfazer/Ignorar/E-mail/celular | prints em `prints/` (mock no navegador) | 3 (mock) | ok |
| 8 | Comandos Tauri | 4–6 | `radar_bills`, `radar_set_status`, `radar_send_cash` compilam | `cargo check -p posta` | 1 | ok; app Tauri real não testado |

## Pendências e fora de escopo
- Fatura sem linha digitável nem Pix (só "valor e vencimento" no texto): fora do MVP.
- PDF escaneado (imagem) ou com senha: fora (sem OCR).
- Integração real com o Worker do RenanCash: só o contrato e o mock.

## Retro
-
