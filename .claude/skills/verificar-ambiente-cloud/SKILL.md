---
name: verificar-ambiente-cloud
description: "Verifica o preparo da VM das sessões cloud do Claude Code: hook SessionStart (.claude/hooks/session-start.sh + .claude/settings.json) que roda scripts/cloud-setup.sh. Use após mudar esses arquivos, o .gitignore de .claude/, package.json/packageManager, pnpm-lock.yaml de forma que afete a instalação ou a seção 'Ambiente cloud' do CLAUDE.md."
---
# Verificar ambiente cloud

## Cobre
- `scripts/cloud-setup.sh`, `.claude/hooks/session-start.sh`, `.claude/settings.json` (hook SessionStart, matcher `startup|resume`, timeout 600 s), `.gitignore` (exceções de `.claude/`), `package.json` (`packageManager`).
- O hook roda o `cloud-setup.sh` a cada sessão cloud (log em `/tmp/cloud-setup.log`) e não faz nada fora dela (`CLAUDE_CODE_REMOTE` diferente de `true`). O script usa o Node 22 da imagem, instala o pnpm do `packageManager`, faz `pnpm install --frozen-lockfile` e termina com `pnpm --filter client typecheck`. Não instala Rust nem dependências do Tauri.

## Roteiro A — rápido, depois de mudar o script (qualquer máquina)
1. Sintaxe: `bash -n scripts/cloud-setup.sh && bash -n .claude/hooks/session-start.sh && node -e 'JSON.parse(require("fs").readFileSync(".claude/settings.json"))'` → sem saída.
2. Fora da nuvem o hook não faz nada: `env -u CLAUDE_CODE_REMOTE bash .claude/hooks/session-start.sh; echo $?` → sem saída, `0`.

## Roteiro B — definitivo, numa sessão cloud nova (depois do merge na `master`)
Só a branch padrão vale para sessões novas. Abra uma sessão no ambiente "Padrão", somente leitura (não rode o setup à mão):
- A mensagem `[cloud-setup] Pronto.` aparece no contexto inicial; `/tmp/cloud-setup.log` sem `ERRO`/`FALHOU`.
- `node -v` → v22 sem ajuste manual; `pnpm -v` casa com o `packageManager`.
- `pnpm dev` sobe em http://localhost:36480 com dados de exemplo (`src/mock.ts`); pare pelo PGID (ver CLAUDE.md).
- Se a VM tiver `cargo`: `cargo test -p mail-core --locked`.

## Armadilhas conhecidas
- O `~/.bashrc` da imagem sai cedo em shell não interativo: o PATH do Node só chega à sessão pelo `$CLAUDE_ENV_FILE`.
- `kill` no PID do `pnpm dev` não derruba o Vite: suba com `setsid` e pare o grupo.
- Encerre processos sempre por PID ou PGID guardado, nunca por nome ou padrão.

## Evidência obrigatória
- Saída do roteiro A; relatório da sessão nova (roteiro B), quando houver.
