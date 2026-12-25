---
name: verificar-anexos
description: Verifica anexos e Cc/Bcc do RenanMail (parsing, multipart, IMAP real e UI em modo mock). Use ao mudar crates/mail-core/src/{attachments,send,imap_sync,store}.rs, o comando save_attachment, Composer.tsx, format.ts, Attachments.tsx (chips da conversa e das bolhas), AttachmentPreview.tsx, PdfPages.tsx, previewKind.ts, mockAttachments.ts, preview.css, o comando read_attachment ou o bloco de anexos do App.tsx/mock.ts.
---

# Verificar anexos e Cc/Bcc

1. `cargo test -q -p mail-core`: `attachments::tests` (lista sem imagem `cid:`, extração por índice, inclusive o índice gravado por versões anteriores, `cid:` vira `data:`, só tipo de imagem da lista em `data:`, nome seguro, assinatura `.p7s`/`.asc` anexada por alguém continua na lista e só a de `multipart/signed` some), `body::tests` (foto grande ou fora do formato vira anexo com `part`, e o índice extrai a parte certa), `tests/tipos_corpus.rs` (todo anexo listado é extraível e vai no encaminhamento) e `send::tests` (Cc/Bcc no envelope, Bcc fora do cabeçalho, multipart/mixed, limite de 25 MB, base64 inválido). `attachments::tests::previa_devolve_o_conteudo_e_recusa_o_inexistente` cobre `extract_for_preview` (conteúdo e anexo inexistente).
2. `pnpm test:imap` (Docker): `envia_com_anexo_e_cc_e_le_de_volta` envia com anexo + Cc por SMTP e lê de volta (destinatário e copiado), conferindo byte a byte via `fetch_raw` + `extract`. Use um arquivo de log próprio (`> /tmp/.../imap-anexos.log`): outros agentes escrevem em `/tmp/claude-1000/imap.log`.
3. Mexeu em `apps/client/src-tauri` (comando `save_attachment`): cargo check no Docker, como em `verificar-mail-core`.
4. UI: `pnpm -C apps/client exec tsc --noEmit` e `pnpm -C apps/client build`; suba `npx vite --port 36480 --strictPort` em `apps/client` (encerre pelo PID, conferindo `readlink /proc/PID/cwd`; `pkill -f` mata a própria shell). Com playwright-core (caminho em `verificar-ui-pastas`), 1280x800 e 390x844:
   - Mensagem "Planta e orçamento da sala de reunião": 3 chips de anexo; imagem inline aparece no corpo; o ícone de download ao lado do chip ("Salvar e abrir") mostra toast "Salvo em ...". Clicar no chip abre a pré-visualização (próximo item). Os chips vêm de `Attachments.tsx` (o mesmo das bolhas): `.jpg`/`.png` com ícone de imagem, os demais com clipe.
   - Pré-visualização (clique no chip, `AttachmentPreview.tsx`), com a mensagem 1100 (pdf, xlsx, jpg) e a mensagem "Anexos variados para conferir" (id 1190 em `mock.ts`; o conteúdo vem de `mockAttachments.ts`, por nome):
     1. jpg: `.pv-img` aparece, título "3 de 3", Esc fecha e o foco volta ao chip; X e clique fora também fecham.
     2. pdf: 4 `.pv-page canvas`, rolar até o fim desenha a última página (PDF.js, build legacy, carregado só nesse momento).
     3. ← → (teclado e botões) trocam de anexo; o nome e "2 de 3" aparecem; trocar durante o carregamento ("foto-lento.png") não mistura conteúdo.
     4. xlsx/docx: "Sem visualização" com Salvar e Salvar e abrir funcionando (toast "Salvo em ...").
     5. "Salvar" dentro da visualização grava como antes (toast "Salvo em /home/renan/Downloads/...").
     Bordas: `.html` e `.svg` "malicioso" não executam (`window.__pwned` indefinido, nenhum `alert`/`dialog`; o html aparece como texto), `pdf-corrompido.pdf` mostra "corrompido" sem travar (o aviso "Indexing all PDF objects" do PDF.js é esperado), mp4 de 40 MB mostra "Grande demais" sem carregar, nome longo não estoura o cabeçalho, `__mockOffline(true)` mostra "Sem conexão" com "Tentar de novo", tema escuro e 390x844 sem rolagem horizontal. Console sem erro.
   - Responder: botão "Cc/Bcc" abre Cc e Bcc; `input[type=file]` aceita arquivos e mostra chips removíveis com tamanho e "x MB de 25 MB"; arquivo de 30 MB é recusado com aviso; o X remove o chip.
   - Console sem erro nem aviso.
5. Print: `/home/renan/.t3/userdata/attachments/posta-anexos.png` (leitor em cima, composer embaixo).
6. Não verificável na nuvem: o comando `read_attachment` real (IPC com `tauri::ipc::Response`, precisa do app Tauri), a CSP do `tauri.conf.json` (blob: em imagem/mídia, worker do PDF.js) e o PDF.js no WebView2/webkit2gtk/Android WebView: confira no app desktop e no APK ao mudar essas partes.
7. Limites conhecidos: salvar/abrir anexo exige rede (o conteúdo é buscado no IMAP sob demanda); no Android o arquivo vai para a pasta Downloads do app e não é aberto automaticamente.
