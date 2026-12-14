---
name: verificar-ui-editor
description: Verifica o editor de escrita do RenanMail (barra estilo Outlook com fonte, tamanho, cor, realce, alinhamento, listas, link, imagem embutida, tabela, desfazer próprio), os chips de destinatários com autocompletar e o envio multipart (mock no navegador + testes do mail-core). Use ao mudar Composer.tsx, Recipients.tsx, richtext.ts, apps/client/src/editor/**, App.tsx (resposta/encaminhar), api.ts, mock.ts, styles.css, send.rs, store.rs (contatos, rascunhos) ou o comando suggest_contacts em src-tauri/src/lib.rs.
---

# Verificar editor de escrita e destinatários

1. `pnpm --filter client test` (inclui `richtext.test.mjs`: `cleanStyle`, `textToHtml`) e `pnpm --filter client typecheck`. No CI: `cargo test -q -p mail-core` (testes `html_vira_multipart_alternative_com_texto_e_html`, `imagem_embutida_vira_parte_cid`, `imagens_embutidas_contam_no_limite`, `contatos_sugeridos_por_frequencia_e_recencia`, `rascunho_*`).
2. Com Docker: `pnpm test:imap` (o teste de anexos envia HTML + texto pelo GreenMail e confere `body_html`/`body_text`). Pare o container `posta-greenmail` depois.
3. `node node_modules/vite/bin/vite.js --port <livre, diferente de 36480> --strictPort` em `apps/client` (guarde o PID do grupo) e playwright-core (`/home/renan/.codex/worktrees/3b95/Auto-Prime-Interno/node_modules/.pnpm/playwright-core@1.63.0/node_modules/playwright-core`), 1280x800, "c" abre o Composer. O corpo é `.composer .rich-body` (`role=textbox` "Mensagem"); a barra é `.tb`; todo painel é `.pop` em portal no `body`.
   - Para: digitar "mari" abre `.suggest-list`; setas movem, Enter e Tab confirmam e criam `.rcpt`; `zeca@x.com,` cria chip; Backspace com campo vazio remove o último; Esc com lista aberta fecha só a lista.
   - Faixa `.composer-cmd`: Enviar, Enviar mais tarde, Anexar, Modelos, Assinatura, Importância, Descartar. Minimizar, Maximizar/Reduzir e Restaurar funcionam.
   - Barra `.tb` (rótulos em `aria-label`): "Fonte" e "Tamanho da fonte" mostram a fonte padrão antes do primeiro clique no texto e a da seleção depois; escolher aplica `font-family`/`font-size` em `<span style>`. "Negrito"/Ctrl+B, itálico, sublinhado, tachado. "Cor da fonte: escolher" abre `.pop-colors` com 70 `.swatch`, "Automática" e campo hexadecimal; "Cor de realce: escolher" idem. "Alinhamento" grava `text-align`. Listas, recuo, citação, linha e "Limpar formatação".
   - Link: Ctrl+K abre o painel com o campo de endereço JÁ focado (`[data-autofocus]`; digitar não pode cair no texto); Enter aplica `<a href="https://…">` sem `style` próprio mesmo em texto de 18 pt; Enter depois do link não clona o `<a>`; URL digitada + espaço vira link.
   - Tabela: "Inserir tabela" abre `.pop-table` com 56 `.tcell`; clicar cria a grade; Tab anda entre células e cria linha no fim; a barra flutuante insere/exclui linha e coluna e exclui a tabela.
   - Imagem: "Inserir imagem" (ou colar/arrastar arquivo) embute `data:` no `<img>`; as alças redimensionam (use a "ne": a "se" pode ficar sob o rodapé); Ctrl+Z desfaz o redimensionamento e a inserção.
   - Desfazer/refazer: Ctrl+Z e Ctrl+Y (ou os botões) voltam e refazem cada comando da barra.
   - Largura: estreitando o Composer, os itens que não cabem vão para "Mais formatação" (`…`), sem quebrar linha nem estourar; em 390x844 a barra tem 390 px e o painel "Mais" cabe na tela.
   - Esc: com um `.pop` aberto fecha só ele (o Composer continua); sem painel, fecha o Composer salvando o rascunho.
   - Colar HTML hostil (`<script>`, `onclick`, `<img onerror>`, `javascript:`, `position:fixed`, `url()`) via `ClipboardEvent` com `DataTransfer`: o `innerHTML` sai sem nada disso; imagem remota é descartada. Colar `<div class="posta-signature">…</div><div class="posta-quote">…</div>` mantém o texto e perde as duas classes (trocar "De" depois não apaga o trecho colado).
   - Esperar ~1,9 s mostra "Rascunho salvo"; Esc, Rascunhos, abrir o rascunho: formatação, tabela e imagem continuam e os chips voltam.
   - Responder (`r`) abre com a assinatura de resposta acima de `.posta-quote`; Encaminhar idem.
   - Configurações → Escrita → "Fonte padrão" (`select[aria-label="Fonte padrão"]`, `"Tamanho padrão"`): mensagem nova abre nessa fonte e a barra a mostra.
   - Tema escuro (`localStorage["posta-mock-settings"] = {"theme":"dark"}`): texto legível; o botão de fundo claro alterna a folha clara.
   - Console sem erro nem aviso (403 de fonte fora do `fs.allow` do vite não conta).
4. Print: `/home/renan/.t3/userdata/attachments/posta-print-editor.png` (texto com cor, realce, lista, tabela e assinatura com logotipo). Encerre o vite pelo PID guardado (`kill -TERM -- -<pgid>`), nunca por nome.
5. Não validável no mock: o comando Tauri `suggest_contacts` no app real, o envio por SMTP de verdade e como Outlook/Gmail desenham a mensagem recebida (imagem `cid:`, tabela, fontes). `src-tauri` não compila no host sem libdbus; os testes Rust rodam no CI.
