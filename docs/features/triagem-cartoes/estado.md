# Triagem em cartões

- Nível: 2 (feature grande de UI, sem dado real em risco: provado só no mock do navegador, sem envio real)
- Etapa: PR em rascunho aberto; falta QA no app Tauri real
- Próximo passo: QA no app real (desktop e Android) e decidir o merge · **com você**
- Branch e PR: `t3/triagem-emails-cartoes` (PR em rascunho para a `master`; sem merge)
- Protótipo: sem protótipo (pedido feito com o Renan dormindo; decisões tomadas pela IA e listadas abaixo)
- PROD: não (o merge na `master` publica release; não fiz merge)
- Atualizado: 30/11/2026

## O que é
Na Entrada, botão "Triagem" (ou tecla T) abre os emails um de cada vez como cartão:
- esquerda (← ou E) arquiva;
- direita (→, L ou H) adia, com os 3 horários de sempre;
- cima (↑ ou R) abre a resposta rápida;
- baixo (↓, J ou espaço) pula.

Tem barra de progresso, desfazer (Z, Backspace ou Ctrl+Z), fim de pilha com "Rever pulados" e tela "Caixa zerada". Funciona com mouse, toque e teclado.

## Decisões
| Data | Decisão | Por quê | Quem decidiu |
|---|---|---|---|
| 30/11 | Entrada pelo botão "Triagem" no cabeçalho da Entrada e pela tecla T | lugar onde a caixa está; T estava livre nos atalhos | IA |
| 30/11 | A pilha é o retrato das linhas visíveis ao abrir (aba Foco ou Outros, conversas agrupadas); o gesto vale para a conversa inteira | é o que a pessoa vê na lista; arquivar meia conversa deixaria o resto na Entrada | IA |
| 30/11 | Emails que chegam durante a triagem não entram na pilha | o contador não muda sob o dedo; ao voltar à caixa eles estão lá | IA |
| 30/11 | Direita abre a escolha com os 3 horários do Adiar existente (Hoje à noite, Amanhã 8h, Próxima segunda); sem data personalizada | reaproveita o adiar da triagem automática; data livre pede um diálogo que quebra o ritmo | IA |
| 30/11 | Cima abre resposta rápida no próprio cartão com "Enviar e arquivar"; "Editor completo" abre o Composer | responder sem sair da pilha; o envio usa o `send` de sempre, com o próprio "Desfazer" | IA |
| 30/11 | Pular não mexe no email; no fim aparece "Rever os N pulados" | pular é adiar a decisão, não uma ação | IA |
| 30/11 | Desfazer da triagem devolve o cartão e reverte arquivar ou adiar, antes ou depois de o servidor receber; não desfaz um envio já feito | envio tem o próprio "Desfazer" no aviso; depois de enviado não há volta | IA |
| 30/11 | Desfazer usa funções de reversão próprias, não a pilha global de Ctrl+Z | o aviso guarda no máximo 3 itens e os antigos confirmam sozinhos, o que reordena a pilha global | IA |

## Provas
| Cenário | Resultado | Prova |
|---|---|---|
| Abrir pelo botão, 43 cartões, contador e barra | passou (mock) | `prints/depois-01-entrada-botao.png`, `depois-02-cartao.png` |
| Arrastar para a esquerda arquiva (43 → 42) | passou (mock) | `depois-03-arrastando-arquivar.png` |
| Direita abre a escolha do adiar; tecla 1 adia | passou (mock) | `depois-04-adiar-escolha.png` |
| Cima abre a resposta rápida | passou (mock, sem enviar) | `depois-05-resposta-rapida.png`, `depois-m4-resposta.png` |
| Pular, desfazer duas vezes (41 → 42) | passou (mock) | GIF `triagem.gif` |
| Fim com pulada → "Rever pulados" → "Caixa zerada" | passou (mock) | `depois-06-fim-com-pulada.png`, `depois-07-caixa-zerada.png` |
| Celular 390 px: toque arrasta, sem rolagem lateral | passou (mock) | `depois-m2-cartao.png`, `depois-m3-arrastando-responder.png`, `depois-m5-caixa-zerada.png` |
| Falha do servidor ao arquivar devolve a mensagem e o cartão | passou (mock recusa "fatura" de propósito) | aba Outros: arquivar a fatura → 4 s depois o cartão volta ao topo, contador volta de 21 para 22 faltam, aviso "Não foi possível mover"; `depois-08-recusa-volta.png` |
| Console sem erro nem aviso | passou (mock) | script playwright, `errors: []` |
| Typecheck, 22 testes, build | passou (local) | `pnpm --filter client typecheck`, `test`, `build` |
| App Tauri real, conta real, Android | não provado | sem ambiente nesta sessão |

## Pendências
- QA no app Tauri real (desktop) e no Android.
- Sem data personalizada no adiar e sem encaminhar pela triagem.
- O projeto não tem lint; o CI roda só typecheck e `cargo test`.
