# Design do leitor

Vale para o corpo da mensagem (`ReaderPane`, `Bubbles`). Como provar: skill `verificar-ui-tipos-de-email`.

## Decisões

- **A2, texto puro:** links clicáveis; citação `>` atrás de "Mostrar citação"; trecho alinhado por espaços em monoespaçado com rolagem lateral própria; assinatura `-- ` discreta.
- **B2, foto no corpo:** fica no corpo, sem repetir como anexo; clique amplia; "Salvar imagem" no visualizador e no menu de contexto.
- **C2, convite:** cartão com dia e mês em destaque, título, horário local, local, organizador e "Adicionar ao calendário". Sem aceitar ou recusar.
- **D1, encaminhado como anexo:** a mensagem de dentro vem sempre aberta; o `.eml` segue nos anexos.
- **E1, `winmail.dat`:** faixa de aviso acima do corpo, com ou sem texto.

## Tokens

Só variáveis de `themes.css`: `--text`, `--strong`, `--muted`, `--line`, `--surface`, `--blue`, `--blue-bg`, `--red`, `--yellow-bg`; `--sa-*` para a área segura. Monoespaçada: `--mono`.

## Regras para o próximo bloco

- Texto do e-mail vira nós do React, nunca `innerHTML`. Link só `http`, `https` e `mailto`, por `openLink`.
- Nada do e-mail entra em `style` ou atributo sem validação. Botão que salva e abre arquivo confere a extensão: o nome vem do remetente.
- Alvo de toque de 44 px no celular; sem rolagem lateral na página; foco visível e alcançável por Tab.
- Movimento curto, só na entrada, respeitando `prefers-reduced-motion`; nada contínuo.
- Trabalho proporcional ao tamanho do e-mail, com teto de nós no DOM; recolhido continua no DOM para imprimir.
- Contraste AA em todos os temas. Cores lidas do CSS aceitam `#rgb` (o build minifica).
- Texto em pt-BR.
