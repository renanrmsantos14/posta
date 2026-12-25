---
name: verificar-ui-acoes
description: Verifica as ações em mensagens do RenanMail (lida/não lida, estrela, responder a todos, encaminhar, seleção em lote, atalhos) em modo mock. Use ao mudar App.tsx, mock.ts, folders.ts, api.ts ou styles.css nessas ações.
---

# Verificar UI de ações em mensagens (mock)

1. `pnpm -C apps/client exec tsc --noEmit` e `pnpm -C apps/client build`.
2. Suba o vite como em `verificar-ui-pastas` (porta 36480, só encerre processo deste worktree).
3. Com playwright-core em 1280x800, confirme:
   - Contador de não lidas na Caixa de entrada (`.nav-item .count`) e pasta "Com estrela" na barra lateral com as mensagens `.star[data-on]`.
   - Mensagem aberta: `s` alterna a estrela e `u` marca não lida, sem animação (nenhum `[data-pop]`); clique na estrela anima (`data-pop`).
   - Caixa de seleção (`[role=option] .check`; a lista é virtualizada, só as linhas visíveis existem no DOM): clique marca, Shift+clique marca intervalo, aparece `.bulk` com "N selecionadas"; Lida/Não lida/Arquivar/Excluir/Estrela valem para todas; `Esc` limpa a seleção.
   - `f` abre a escrita com "Fwd:" e o corpo com "---------- Mensagem encaminhada ----------"; `a` preenche todos os destinatários sem a própria conta.
   - Barra de ações `.cmdbar` (só ícones, no cabeçalho do leitor `.reader-head`) em uma linha a 1024, 1280 e 1440 px: todo `.cmd-slot` sem `data-over` fica inteiro dentro do `.cmdbar` e antes da busca; os com `data-over` (invisíveis) aparecem no "Mais ações" (`.cmd-more`). Varra o viewport de 740 a 1900 px: o último botão visível nunca passa de `.reader-head .search` e o "Mais" nunca some.
   - Atalhos estilo Outlook com mensagem selecionada: `Delete` remove a linha e mostra toast com Desfazer, `Ctrl+Z` devolve; `Ctrl+R` / `Ctrl+Shift+R` / `Ctrl+F` abrem o Composer; `Ctrl+N` novo email; `Ctrl+Q` / `Ctrl+U` lida/não lida; `Insert` sinaliza; `j`/`k` e setas movem o foco (roving tabindex, anel de foco visível).
   - Menu de contexto (clique direito) na linha, numa pasta da Rail e no leitor: `role=menu`, itens Responder, Arquivar, Excluir, Mover para, Adiar, Categorias; Esc fecha; axe sem Critical/Serious com o menu aberto.
   - Arrastar linhas (várias marcadas arrastam juntas; fantasma com a contagem): soltar em pasta move, Ctrl copia, Lixeira/Arquivo com Desfazer; anuncia pelo toast (aria-live); arquivos soltos no Composer viram anexos (`data-fileover` durante o arrasto). Detalhes em `verificar-ui-pastas`.
   - Ações no hover da linha (`.row-tools`): Excluir, Arquivar, Lida/Não lida, Fixar.
   - Teclado no menu: ao abrir, o foco vai ao primeiro item (`activeElement` dentro de `role=menu`); setas/Home/End movem; → abre o submenu e ← devolve o foco ao item pai; Tab e Esc fecham, e Esc devolve o foco à linha.
   - Atalhos inertes em campos (Delete/j/e no campo de busca não agem) e setas/Home/End só mudam a seleção com o foco na lista ou livre (não com o foco num botão da Rail).
   - Altura das linhas por densidade (`.list-spacer`): Compacta 32, Média 56, Confortável 78 px, sem sobreposição com os cabeçalhos de data.
   - "Encaminhar como anexo": clique direito numa linha (item `Encaminhar como anexo`; com 3 linhas marcadas `Encaminhar 3 como anexo`) e botão da faixa (`.cmd-slot[data-cmd=fwdEml]`, mesmo rótulo): o Composer abre com assunto `Enc: …` / `Enc: 3 mensagens` e um chip `.eml` por mensagem; o X de um chip o remove. Detalhes e offline em `verificar-anexos`.
   - Console sem erro nem aviso.
4. Print: sobrescreva `/home/renan/.t3/userdata/attachments/posta-acoes.png` (lista com seleção, estrelas e contadores). Encerre o vite.
5. Backend: rode `verificar-mail-core` (inclui o cargo check do `posta` no Docker, pois os comandos novos de lib.rs não compilam no host).
