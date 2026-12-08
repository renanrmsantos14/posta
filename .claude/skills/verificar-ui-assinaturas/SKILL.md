---
name: verificar-ui-assinaturas
description: Verifica as assinaturas do RenanMail em modo mock (navegador): várias por conta, ricas com imagem e HTML, padrão por conta para mensagem nova e para resposta, escolha ao escrever e migração da assinatura antiga em texto. Use ao mudar signatures.ts, SignatureSettings.tsx, SettingsPage.tsx (seção Assinaturas), Composer.tsx (menu Assinatura, troca de conta em "De"), App.tsx (signatureFor, removeAccount) ou as chaves `signatures`, `sigdef:<conta>`, `signature:<conta>`.
---

# Verificar assinaturas

Chaves: `signatures` (JSON `[{id,name,html,account}]`, `account` vazio = todas as contas), `sigdef:<conta>` (JSON `{fresh, reply}`), legado `signature:<conta>` (texto puro; aparece como assinatura de id `legacy-<conta>` até ser editada).

1. `pnpm --filter client test` (`signatures.test.mjs`: leitura, migração do legado, padrões, bloco `posta-signature`) e `pnpm --filter client typecheck`.
2. Suba o vite em porta livre (diferente de 36480) em `apps/client` e use playwright-core como em `verificar-ui-editor`. O mock traz as assinaturas "Completa" (da primeira conta, com logotipo) e "Curta" (todas as contas).
3. No Composer ("c"):
   - Mensagem nova abre com a assinatura padrão da conta em `.posta-signature` no fim do corpo.
   - Botão "Assinatura" (`.composer [aria-label="Assinatura"]`) abre `.pop-sig`: lista as assinaturas da conta + as de todas as contas, marca a atual, "Sem assinatura" e "Gerenciar assinaturas…". Escolher outra troca só o bloco (o texto escrito fica); "Sem assinatura" remove o bloco; Ctrl+Z desfaz a troca.
   - Trocar a conta em `select[aria-label="De"]`: entra a assinatura padrão da nova conta e o texto fica. Outro remetente da mesma conta não mexe no texto.
   - Responder (`r`) e Encaminhar usam a assinatura de "Respostas e encaminhamentos", acima de `.posta-quote`; a assinatura dentro da mensagem citada não é tocada.
   - Rascunho retomado (Rascunhos → abrir): se a pessoa apagou a assinatura do texto, trocar "De" NÃO põe outra; se ainda há uma, ela é trocada pela padrão da nova conta.
   - "Gerenciar assinaturas…" minimiza o Composer e abre Configurações → Assinaturas; Esc fecha só as Configurações e o Composer continua minimizado.
4. Em Configurações → Assinaturas:
   - "Nova assinatura" cria, foca o nome e abre o editor (mesma barra do Composer, adaptada à largura); nome, conta ("Todas as contas" ou uma) e conteúdo gravam sozinhos.
   - Alternar Visual/HTML: o HTML digitado passa pelo `sanitizeHtml` (`<script>`, `onclick`, `javascript:` somem ao voltar para Visual); colar ou arrastar imagem embute o logotipo (máx. 640 px de largura).
   - "Assinatura padrão": por conta, um seletor para "Mensagens novas" e outro para "Respostas e encaminhamentos", com "Nenhuma" e só as assinaturas que valem para a conta; a lista à esquerda marca "Padrão".
   - Duplicar cria cópia; Excluir pede confirmação; excluir a que era padrão deixa a conta em "Nenhuma".
   - Esc com um `.pop` aberto fecha só o painel.
5. Remover uma conta (Configurações → Contas) apaga as assinaturas só dela e o `sigdef:` dela; as de "Todas as contas" ficam.
6. Print: `/home/renan/.t3/userdata/attachments/posta-print-assinaturas.png` e `posta-print-menu-assinatura.png`. Encerre o vite pelo PID guardado.
7. Não validável no mock: logotipo embutido chegando como `cid:` no destinatário (teste Rust `imagem_embutida_vira_parte_cid` no CI) e a gravação real em SQLite (`settings`).
