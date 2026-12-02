#!/usr/bin/env bash
# Prepara a VM das sessões cloud do Claude Code: Node 22, pnpm do packageManager, dependências do
# front e checagem rápida (typecheck, o mesmo job `front` do CI). Chamado pelo hook SessionStart
# (.claude/hooks/session-start.sh). Idempotente. Rust/Tauri não são instalados: ver "Ambiente cloud" no CLAUDE.md.
set -euo pipefail
log() { printf '\n[cloud-setup] %s\n' "$*"; }

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"

WANT=22
HAVE="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [ "$HAVE" -lt "$WANT" ]; then
  for d in "${NVM_DIR:-}" /opt/nvm "$HOME/.nvm"; do
    if [ -n "$d" ] && [ -s "$d/nvm.sh" ]; then export NVM_DIR="$d"; break; fi
  done
  if [ ! -s "${NVM_DIR:-}/nvm.sh" ]; then
    export NVM_DIR="$HOME/.nvm"
    curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
  fi
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  nvm use "$WANT" >/dev/null 2>&1 || { log "Instalando Node $WANT (atual: $HAVE)"; nvm install "$WANT" >/dev/null; }
fi
log "Node $(node -v)"
# O shell da sessão não lê ~/.bashrc: o PATH vai pelo arquivo de ambiente da sessão.
if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
  echo "export PATH=\"$(dirname "$(command -v node)"):\$PATH\"" >> "$CLAUDE_ENV_FILE"
fi

PM_FIELD="$(node -p 'require("./package.json").packageManager||""')"
corepack enable
corepack prepare "${PM_FIELD:-pnpm@latest}" --activate
pnpm install --frozen-lockfile

if command -v cargo >/dev/null; then
  log "$(cargo --version) disponível (cargo test -p mail-core roda sem dependências do Tauri)"
else
  log "AVISO: sem cargo na VM; testes do mail-core só no CI"
fi

pnpm --filter client typecheck
log "Pronto. Node $(node -v), pnpm $(pnpm -v), typecheck do front ok."
