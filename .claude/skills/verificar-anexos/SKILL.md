---
name: verificar-anexos
description: Verifica anexos e Cc/Bcc do RenanMail (parsing, multipart, IMAP real e UI em modo mock). Use ao mudar crates/mail-core/src/{attachments,send,imap_sync,store}.rs, o comando save_attachment, Composer.tsx, format.ts, Attachments.tsx (chips da conversa e das bolhas) ou o bloco de anexos do App.tsx/mock.ts.
---

# Verificar anexos e Cc/Bcc

1. `cargo test -q -p mail-core`: `attachments::tests` (lista sem imagem `cid:`, extração por índice, inclusive o índice gravado por versões anteriores, `cid:` vira `data:`, só tipo de imagem da lista em `data:`, nome seguro, assinatura `.p7s`/`.asc` anexada por alguém continua na lista e só a de `multipart/signed` some), `body::tests` (foto grande ou fora do formato vira anexo com `part`, e o índice extrai a parte certa), `tests/tipos_corpus.rs` (todo anexo listado é extraível e vai no encaminhamento) e `send::tests` (Cc/Bcc no envelope, Bcc fora do cabeçalho, multipart/mixed, limite de 25 MB, base64 inválido).
   - "Encaminhar como anexo" (`eml_attach.rs`): `cargo test -p mail-core eml_attach` (nome seguro do `.eml`, nomes distintos para o mesmo assunto, limite de 25 MB) e `--test eml_forward_roundtrip` (ida e volta com `mail_parser`: remetente, data, corpo e anexos originais, inclusive um `.eml` dentro, byte a byte). A mensagem em ASCII com linhas até 998 sai `message/rfc822` + `7bit` (a RFC 2046 proíbe base64 nele); com 8 bits crus ou linha maior sai `application/octet-stream` + base64, ainda `.eml`. Se rustc < 1.98 (mail-parser), use `--ignore-rust-version`.
2. `pnpm test:imap` (Docker): `envia_com_anexo_e_cc_e_le_de_volta` envia com anexo + Cc por SMTP e lê de volta (destinatário e copiado), conferindo byte a byte via `fetch_raw` + `extract`. Use um arquivo de log próprio (`> /tmp/.../imap-anexos.log`): outros agentes escrevem em `/tmp/claude-1000/imap.log`.
3. Mexeu em `apps/client/src-tauri` (comando `save_attachment`): cargo check no Docker, como em `verificar-mail-core`.
4. UI: `pnpm -C apps/client exec tsc --noEmit` e `pnpm -C apps/client build`; suba `npx vite --port 36480 --strictPort` em `apps/client` (encerre pelo PID, conferindo `readlink /proc/PID/cwd`; `pkill -f` mata a própria shell). Com playwright-core (caminho em `verificar-ui-pastas`), 1280x800 e 390x844:
   - Mensagem "Planta e orçamento da sala de reunião": 3 chips de anexo; imagem inline aparece no corpo; clicar num chip mostra toast "Salvo em ...". Os chips vêm de `Attachments.tsx` (o mesmo das bolhas): `.jpg`/`.png` com ícone de imagem, os demais com clipe.
   - Responder: botão "Cc/Bcc" abre Cc e Bcc; `input[type=file]` aceita arquivos e mostra chips removíveis com tamanho e "x MB de 25 MB"; arquivo de 30 MB é recusado com aviso; o X remove o chip.
   - Console sem erro nem aviso.
5. Print: `/home/renan/.t3/userdata/attachments/posta-anexos.png` (leitor em cima, composer embaixo).
6. Limites conhecidos: salvar/abrir anexo exige rede (o conteúdo é buscado no IMAP sob demanda); no Android o arquivo vai para a pasta Downloads do app e não é aberto automaticamente.
7. "Encaminhar como anexo" em mock (menu de contexto, faixa `.cmd-slot[data-cmd=fwdEml]` e "Mais ações" no celular): abre o Composer com assunto "Enc: <assunto>" ("Enc: N mensagens" para várias), 1 chip `<assunto>.eml` por mensagem, corpo só com a assinatura; o X remove um chip; com `__mockOffline(true)` aparece o toast "Sem conexão: a mensagem ainda não foi baixada…" e o Composer não abre. Não verificável na nuvem: envio SMTP real e abrir o `.eml` recebido no Outlook/Gmail.
