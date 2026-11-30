# Conversa sem repetição

- Nível: 2 (núcleo + UI + coluna nova no cache SQLite local; sem dado real em risco: o cache é recriável)
- Etapa: 5 de 7 Construir
- Próximo passo: visualização em bolhas no leitor, com interruptor · sozinho
- Branch e PR: t3/conversa-sem-repeticao (base origin/master) · ainda não
- Protótipo: sem protótipo (segue o visual do fio dobrável atual)
- Go: 30/11/2026 01:02, delegado pela thread orquestradora (ideia escolhida pelo Renan, trabalho autônomo de madrugada; PR só em rascunho)
- PROD: ainda não (o merge na `master` publica release; não faço merge)
- Atualizado: 30/11/2026 01:02

## Decisões
| Data | Decisão | Por quê | Quem decidiu |
|---|---|---|---|
| 30/11 | Corte por mensagem no `mail-core` (`quotes.rs`), sobre a parte texto; o HTML só decide quando a mensagem não tem parte texto | a parte texto preserva os `>` e mostra resposta intercalada; o `html_to_text` apaga os `>` | IA |
| 30/11 | Resultado gravado em `messages.fresh` + `fresh_rev` (versão do algoritmo), calculado na 1ª abertura com corpo; `set_body` invalida | não reprocessa; não pesa no sync inicial (só mensagens abertas); subir `CUT_REV` recalcula | IA |
| 30/11 | Na dúvida não corta: resposta intercalada, encaminhamento (assunto Fwd/ENC ou marcador), 1 linha `>` solta, corte que sobraria vazio | regra do pedido: nunca apagar texto novo | IA |
| 30/11 | Assinatura repetida detectada na UI, por conversa (sufixo comum de 2+ linhas entre mensagens do mesmo remetente) | depende das outras mensagens do fio; a UI já tem os corpos; evita comando Tauri novo | IA |
| 30/11 | Interruptor por conversa no cabeçalho do fio, padrão desligado (visualização atual); vale durante a sessão | pedido: padrão = visualização atual. Lembrar entre sessões fica como pendência | IA |
| 30/11 | Encaminhamentos ficam inteiros | o conteúdo encaminhado é novo para quem lê | IA |

## Tarefas e provas
| # | Tarefa | Depende de | Cenário (ação → resultado) | Prova | Nível | Resultado |
|---|---|---|---|---|---|---|
| 1 | `quotes.rs` + corpus | — | 25 e-mails fictícios pt/en (Gmail, Outlook, Apple, Thunderbird; texto e HTML), 14 que NÃO podem cortar | `cargo test -p mail-core --test quotes_corpus` 25/25 | 4 | passou |
| 2 | Cache no `store.rs` | 1 | abrir grava `fresh`/`fresh_rev`; 2ª abertura lê do banco; `set_body` invalida; só-cabeçalho não calcula | testes `corte_de_citacao_*`, `so_cabecalho_*`; suíte toda verde | 4 | passou |
| 3 | Bolhas + interruptor na UI | 2 | fio de cotação com 8 respostas → bolhas só com o texto novo; "ver citação" mostra o original | — | — | não provado |

## Pendências e fora de escopo
- Lembrar o interruptor entre sessões / opção global em Configurações.
- `src-tauri` não muda (o `MessageDetail` passa direto), mas não compila neste host: o app Tauri real não foi provado.

## Retro
-
