# Editor completo e assinaturas ricas

## Objetivo
Fechar os itens 5 e 6 da auditoria contra o Outlook: escrever com um editor completo (fonte, tamanho, cores, alinhamento, tabela, imagem embutida) e ter várias assinaturas ricas por conta, com escolha ao escrever.

## Fora de escopo
- Pincel de formatação, texto da direita para a esquerda, maiúsculas/minúsculas, espaçamento entre linhas, seletor de emoji.
- Redimensionar coluna de tabela arrastando e mesclar células.
- Imagens remotas (http) no corpo: continuam descartadas na limpeza (privacidade); só entram imagens embutidas.
- Sincronizar assinaturas com o servidor (Exchange/Gmail): ficam locais.

## Cenários de aceite
1. Barra de formatação: fonte, tamanho (pt), negrito, itálico, sublinhado, tachado, cor do texto, realce, marcadores, numeração, recuos, alinhamento (4), link, imagem, tabela, citação, linha, estilos (Normal, Título 1 a 3), subscrito, sobrescrito, limpar → cada um muda o HTML e o botão mostra o estado da seleção.
2. Barra estreita → o que não cabe vai para "Mais"; nada some.
3. Tabela: grade escolhe linhas x colunas; com o cursor na tabela aparece a barra de tabela (linha acima/abaixo, coluna à esquerda/direita, excluir linha/coluna/tabela); Tab anda entre células e cria linha no fim.
4. Imagem: botão ou colar insere embutida; clicar seleciona, a alça redimensiona, a barra oferece tamanhos e remover.
5. Link: Ctrl+K abre texto + endereço; dentro de um link permite editar e remover; URL digitada vira link ao dar espaço.
6. Desfazer/refazer próprios (Ctrl+Z, Ctrl+Y) cobrem digitação e todos os comandos, inclusive tabela e imagem.
7. Colar mantém a formatação segura (cores, tamanhos, tabelas); Ctrl+Shift+V cola só o texto; HTML hostil (script, eventos, `javascript:`, `url()`, imagem remota) nunca entra.
8. Envio: imagens embutidas saem como partes `cid:` em `multipart/related`; o HTML ganha a fonte padrão escolhida em Configurações, Escrita.
9. Assinaturas: várias, com nome, conta (ou todas), corpo rico com imagem e edição do HTML; padrão por conta para mensagens novas e para respostas/encaminhamentos.
10. Ao escrever: a assinatura padrão entra sozinha (nova, responder, responder a todos, encaminhar); o menu "Assinatura" troca ou remove; trocar a conta em "De" troca a assinatura.
11. Assinatura antiga (texto por conta) continua valendo sem ação do usuário.
12. Tema escuro: botão mostra a mensagem em fundo claro, como o destinatário vê.

## Dados
- `signatures`: JSON `[{ id, name, html, account }]` (`account` vazio = todas as contas). `signature:<conta>` (legado, texto) vira a assinatura `legacy-<conta>` enquanto não houver outra com esse id.
- `sigdef:<conta>`: JSON `{ fresh, reply }` com o id da assinatura padrão ("" = nenhuma).
- `composeFont`: JSON `{ family, size }` da fonte padrão de escrita.
- No HTML: `div.posta-signature` (assinatura), `div.posta-quote` (original citada), `div.posta-body` (fonte padrão no envio).

## Dependentes do que muda
- `sanitizeHtml`/`outgoingHtml` (Composer, resposta rápida da triagem, rascunhos, envio agendado): passam a manter estilo seguro e imagem embutida.
- `send.rs::build`: mensagem com imagem embutida ganha `multipart/related`; sem imagem, igual a antes.
- `verificar-ui-editor`: receita refeita.

## Irreversível
Nada. As chaves antigas de assinatura não são apagadas.
