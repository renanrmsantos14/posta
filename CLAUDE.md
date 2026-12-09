# Posta

Cliente de e-mail desktop/Android (Tauri 2: `crates/mail-core` em Rust, `apps/client` em React/Vite). Veja o README para comandos e estrutura.

## Ambiente cloud (sessões cloud do Claude Code)

- Ambiente "Padrão" em claude.ai/code. O preparo da VM roda no hook SessionStart (`.claude/hooks/session-start.sh` → `scripts/cloud-setup.sh`, log em `/tmp/cloud-setup.log`); o setup script do ambiente fica vazio. Não precisa de `NODE_AUTH_TOKEN` (sem registro privado).
- Roda na VM: Node 22, pnpm, `pnpm --filter client typecheck`, `pnpm dev` (UI no navegador, porta 36480, dados de exemplo de `src/mock.ts`) e verificação visual com o Chromium da imagem (skill `print-nuvem`).
- Rust: o setup não instala toolchain. Se a imagem já trouxer `cargo`, `cargo test -p mail-core` pode rodar lá (não provado); senão testes do `mail-core` ficam no CI.
- Não verificável na VM: o app Tauri real (precisa de `libwebkit2gtk` e keyring), IMAP/SMTP/OAuth com contas reais, notificações e janela nativa, build do Android. Declare como "não verificado na nuvem".
- Proibido na nuvem: `pnpm release` / `scripts/release.mjs`, tags e publicação de release, build de instaladores ou APK, updater, qualquer uso de credenciais de e-mail reais.
- Dev: `setsid bash -c 'echo $$ > /tmp/dev.pgid; exec pnpm dev' > /tmp/dev.log 2>&1 &`; pare com `kill -TERM -- -$(cat /tmp/dev.pgid)` (matar só o PID do `pnpm` deixa o Vite vivo). Nunca mate por nome.
- Skills de verificação ficam em `.claude/skills/` (versionadas); veja `verificar-ambiente-cloud`.
