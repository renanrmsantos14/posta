# Editor completo e assinaturas ricas

- Nível: 2 (várias telas, formato novo de configuração, envio)
- Etapa: 7 de 7 Entregar
- Próximo passo: merge do PR com o CI verde · Renan
- Branch e PR: t3/assinatura-rica-editor-completo · https://github.com/renanrmsantos14/posta/pull/99
- Protótipo: sem protótipo (Renan pediu para não ser consultado)
- Go: 08/12/2026 06:57 por Renan, na frase do pedido ("pode refazer ambos neste app... não me consulte")
- PROD: não se aplica (release automático no merge na master)
- Atualizado: 08/12/2026 07:55

## Decisões
| Data | Decisão | Por quê | Quem decidiu |
|---|---|---|---|
| 08/12/2026 | Editor próprio sobre `contentEditable`, sem biblioteca | E-mail precisa de HTML permissivo com estilo inline (citações, assinaturas coladas do Outlook); editores de esquema descartam isso e pesam no bundle | Renan Code |
| 08/12/2026 | Histórico de desfazer próprio (instantâneos) | Operações de tabela, imagem e tamanho de fonte mexem no DOM e quebram o desfazer nativo | Renan Code |
| 08/12/2026 | Imagens embutidas saem como `cid:` (`multipart/related`) | Gmail e Outlook não mostram `data:` no corpo | Renan Code |
| 08/12/2026 | Imagens remotas continuam fora do editor | Responder não deve disparar rastreador da mensagem citada | Renan Code |
| 08/12/2026 | Fonte padrão de escrita Calibri/Arial 11 pt, configurável | Sem fonte declarada o Outlook mostra Times New Roman | Renan Code |
| 08/12/2026 | Painel de escrita de 560 para 640 px | A barra completa precisa de largura | Renan Code |
| 08/12/2026 | HTML colado ou arrastado perde as marcas `posta-signature`/`posta-quote` | Trecho copiado de outra mensagem do app passava por assinatura de quem escreve e sumia na troca de conta (achado da revisão) | Renan Code |
| 08/12/2026 | Rascunho retomado sem assinatura no texto não ganha outra ao trocar a conta | O rascunho não guarda qual assinatura estava em uso (achado da revisão) | Renan Code |

## Tarefas e provas
Provas no navegador headless com os dados de exemplo (`src/mock.ts`), console sem erro nem aviso; prints em `prints/`.

| # | Tarefa | Depende de | Cenário (ação → resultado) | Prova | Nível | Resultado |
|---|---|---|---|---|---|---|
| 1 | Limpeza de HTML com estilo seguro e imagem embutida | | 7 | `richtext.test.mjs`; colagem hostil no navegador (sem `script`, `on*`, `javascript:`, `position:fixed`) | navegador (mock) | passou (local) |
| 2 | Motor do editor, barra completa, "Mais", histórico | 1 | 1, 2, 5, 6, 12 | fonte, tamanho, cor, realce, alinhamento, listas, link (Ctrl+K), desfazer/refazer, tema escuro, 390×844 · `prints/depois-editor.png`, `depois-cores.png`, `depois-editor-escuro.png`, `depois-celular.png` | navegador (mock) | passou (local) |
| 3 | Tabela e imagem | 2 | 3, 4 | grade 8×7, Tab entre células, barra da tabela; inserir, redimensionar e desfazer imagem · `prints/depois-tabela.png` | navegador (mock) | passou (local) |
| 4 | Assinaturas: modelo, Configurações, menu ao escrever | 2 | 9, 10, 11 | `signatures.test.mjs`; criar, HTML, padrões, excluir, menu no Composer, troca de conta, resposta · `prints/depois-assinaturas.png`, `depois-menu-assinatura.png` | navegador (mock) | passou (local) |
| 5 | Envio com `cid:` e fonte padrão | 1 | 8 | testes Rust `imagem_embutida_vira_parte_cid` e `imagens_embutidas_contam_no_limite` no CI do PR; fonte padrão conferida no editor | CI | no CI do PR |
| 6 | Verificação (`verificar-ui-editor`, `verificar-ui-assinaturas`) | 2 a 5 | todos | skills refeitas/criadas e índice atualizado no mesmo commit | | feito |

Revisão: Opus (segurança do sanitizador e de `extract_inline`, sem contorno encontrado; 2 achados baixos corrigidos) e duas passadas de simplificação (Sonnet).

## Pendências e fora de escopo
- Ver "Fora de escopo" na spec.
- Não provado em ambiente real: envio por SMTP e como Outlook/Gmail desenham a mensagem recebida (imagem `cid:`, tabela, fontes); app Tauri instalado. Conferir após o release.
- `AccountDialog`/`AccountSteps` ainda gravam a assinatura inicial em `signature:<conta>` (texto); ela aparece em Assinaturas como legado e pode ser editada lá.

## Retro
- Painel que nasce invisível até ter posição não recebe `autoFocus`: o foco inicial precisa ser dado depois de posicionar (`data-autofocus`).
- `insertHTML` "preserva" o estilo de origem e injeta `style` no trecho inserido; para link e imagem, inserir pelo DOM.
- A `master` local estava parada na v0.1.39: o print "antes" tem de sair de `HEAD`/`origin/master`, não da `master` local.
