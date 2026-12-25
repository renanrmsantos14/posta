# Design do Posta (RenanMail)

Decisões visuais que valem para toda tela. Tokens e temas: `apps/client/src/themes.css`. Componentes: `apps/client/src/styles.css`.

## Tom
- Consolidado e minimalista, sem ser seco: superfície chapada, fio de 1 px e um destaque só (`--blue`). Sem degradê decorativo, sem vidro (`backdrop-filter`), sem brilho.
- Tipos: Geist no texto, Geist Mono em atalhos e números, Newsreader (serifa) nos títulos (e-mail, página, diálogo) e na marca.
- Cor só por token (`--bg --surface --rail --text --strong --muted --faint --line --hover --selected --blue --blue-bg`). Cor literal fora de `themes.css` não entra.
- Cantos `--r6`, `--r8` e `--r12`. Sombra só no que flutua (Escrever, diálogo, menu).

## Esperas
- Nenhuma espera fica sem retorno e nenhuma é texto solto ("Carregando…"): o lugar do conteúdo ganha fantasmas com a forma dele (`Skeletons.tsx`).
- O fantasma só aparece depois de ~150 ms: carga rápida não pisca. Pulso lento e único (1,4 s), sem brilho correndo.
- O que já se sabe aparece na hora: ao abrir um e-mail, assunto e remetente vêm da linha e só o corpo espera.
- Trabalho sem fim conhecido (sincronizar, abrir): fio de 2 px em `--blue`.
- Lista vazia só se afirma com a resposta em mãos; durante a carga é espera.

## Movimento
- Serve para mostrar de onde a coisa veio, nunca de enfeite. Só `transform`, `opacity` e `clip-path` animam.
- Só anima o que veio de um toque do ponteiro. Teclado entra seco; "reduzir movimento" no sistema deixa só a opacidade.
- Durações: pressão 160 ms (`scale(0.97)`), voo do assunto até o título 220 ms, Escrever e conteúdo do leitor 240 ms, marcação do item ativo que desliza 360 ms (mola sem quique), cascata da lista 360 ms com 18 ms entre linhas, tema em círculo 520 ms.
- Curvas: `--ease-out` para entrar e sair, `--ease-drawer` nas folhas do celular. Nunca `ease-in`, nunca `transition: all`.
- View Transition só na troca de tema. No caminho quente (abrir e-mail, trocar de pasta) ela segura a tela nova: abrir e-mail ficou 2,3× mais lento no medidor.
- Movimento nunca engole clique: durante o círculo do tema a página não recebe toque, então o clique encerra o círculo e segue para o que está embaixo.
- Mudou movimento ou espera: skill `verificar-ui-movimento` e `scripts/ui-bench.mjs` (nada piora mais de ~10%).
