# Galeria "antes": como o leitor mostra cada tipo de e-mail hoje

Base: parser real copiado (imap_sync::parse + Store::insert_messages/get) -> corpus.json; leitor em modo mock no Chromium da VM
(claro/escuro 1280x800, celular 390x844). Medidas em medidas.json e medidas-controle.json.
Não verificado na nuvem: app Tauri, IMAP real, WebView2/WebKit.
"Visto" = está no print ou foi medido. "Suposto" = inferência minha.
Foto de 24/12/2026, antes de qualquer mudança. No repositório ficaram as folhas `prints/antes-*.png`; os prints por item citados na coluna Prova não foram guardados.
As folhas `prints/antes-*.png` vieram do servidor de desenvolvimento. Os pares `prints/pares-*.png` (25/12) refazem o "antes" no build de produção, ao lado do "depois".
Os `.eml` estão em `crates/mail-core/tests/fixtures/tipos/`; o item 22 foi medido com imagem de 1,3 MB e entrou no repositório com uma de 21 KB.

| Item | O parser devolveu (visto) | Tela (visto) | Defeito | Gravidade | Prova |
|---|---|---|---|---|---|
| 01 texto-flowed | só texto, 1025 car.; quebras e espaços finais mantidos | linhas não são reunidas (ruim no celular); URLs/e-mail sem link (0 links); citação ">" crua | feio | média | prints/01-texto-flowed-celular.png |
| 02 texto-sistema | só texto, 865 car., acentos ok | colunas desalinhadas (fonte proporcional); no celular o valor cai para a linha de baixo; URL sem link | feio | média | prints/02-texto-sistema-celular.png |
| 03 newsletter-600 | html 1954 | faixas ok; imagem bloqueada deixa vazio grande; celular com zoom 0,563, texto minúsculo (media query não evita) | feio (celular) | média | prints/03-newsletter-600-celular.png |
| 04 newsletter-escuro | html 870 | adapta ao claro/escuro (no mock, tema "Sistema") | nenhum | - | prints/04-newsletter-escuro-escuro.png |
| 05 outlook-word | html 6434 com 2 data: e 0 cid:; anexo image001.png | logo aparece E vira anexo; no escuro fica cartão branco | feio | média | prints/05-outlook-word-escuro.png |
| 06 gmail-resposta | html 624, fresh=96 | ok nos 3 modos | nenhum | - | prints/06-gmail-resposta-claro.png |
| 07 iphone-foto-html | html com as 2 partes; 0 anexos | texto aparece, FOTO SOME | conteúdo perdido | alta | prints/07-iphone-foto-html-claro.png |
| 08 iphone-foto-texto | body_text só a 1ª parte (42 car.); 0 anexos | FOTO E TEXTO DEPOIS DELA somem | conteúdo perdido | alta | prints/08-iphone-foto-texto-claro.png |
| 09 so-imagem | corpo vazio, 0 anexos | tela vazia, sem anexo | em branco | alta | prints/09-so-imagem-claro.png |
| 10 convite-google | html 599; anexos anexo-1 (text/calendar) e invite.ics | convite em HTML ok; 2 chips do mesmo convite, um sem nome | feio | baixa | prints/10-convite-google-claro.png |
| 11 convite-outlook | corpo vazio; anexo-1 | tela vazia com chip "anexo-1" (sem data, local, nada) | em branco | alta | prints/11-convite-outlook-claro.png |
| 12 encaminhado-anexo | texto 24; original.eml | ok; abrir o .eml não testado | nenhum | - | prints/12-encaminhado-anexo-claro.png |
| 13 encaminhado-inline | corpo vazio; anexo-1 (message/rfc822) | tela vazia com chip "anexo-1" | em branco | alta | prints/13-encaminhado-inline-claro.png |
| 14 amp | html ok; anexo-1 text/x-amp-html | corpo ok; chip fantasma "anexo-1" | feio | baixa | prints/14-amp-claro.png |
| 15 smime-assinado | html ok; smime.p7s | corpo ok; chip smime.p7s | feio | baixa | prints/15-smime-assinado-claro.png |
| 16 devolucao | texto ok; anexo-1, anexo-2 | texto ok; 2 chips fantasma | feio | baixa | prints/16-devolucao-claro.png |
| 17 html-longo | html 160 mil car. | iframe trava em 30000 px (conteúdo 50620; celular 88680); o resto só por rolagem interna (scrollTop via script chega ao fim; roda/toque não testados) | feio (rolagem dupla) | baixa | prints/extra/17-html-longo-claro-rolagem-interna.png |
| 18 html-vh | html 486 | TELA EM BRANCO: iframe com 0 px (conteúdo 189 px) nos 3 modos | em branco | alta | prints/18-html-vh-claro.png |
| 18b sonda: só min-height:100vh | (fora do corpus, HTML direto no mock) | iframe cresce sozinho até 30000 px (15643 aos 6 s, 30000 aos 12 s): vazio enorme | feio | alta | prints/extra/18-sonda-so-min-height-100vh.png |
| 19 tabela-larga | html 3107 | inteira, mas zoom 0,543 (desktop) e 0,319 (celular): ilegível | feio | média | prints/19-tabela-larga-celular.png |
| 20 transacional | html 2787 | fundo cinza e cartão branco removidos; no escuro o título fica cinza apagado | feio | média | prints/20-transacional-escuro.png |
| 21 html-simples | html 241 | ok | nenhum | - | prints/21-html-simples-claro.png |
| 22 imagem-inline-grande | html 1,8 MB (data:); anexo arte.jpg | imagem aparece E vira anexo | feio | baixa | prints/22-imagem-inline-grande-claro.png |
| 23 winmail | corpo vazio; winmail.dat | tela vazia com o anexo (decodificar está fora do escopo) | em branco | baixa | prints/23-winmail-claro.png |

## Causas
Vistas no código/medida:
- 05/22: attachments::list recebe o HTML depois de inline_cids trocar cid: por data:, então o filtro nunca acha o cid. O teste existente passa HTML com cid: e não pega.
- 07/08: foto sem Content-ID entre partes de texto não entra em msg.attachments(); body_text usa só text_body().next().
- 05 escuro: keepsOwnColors casa "url(" do <style> VML dentro de comentário condicional (url(#default#VML)) -> themed=false.
- 20: #f4f4f4 conta como fundo "quase branco" (>=240) -> e-mail tratado como sem fundo próprio.
Supostas: 18 = o ajuste de altura do HtmlBody realimenta unidades relativas à altura do iframe (vh cresce; com height:100% junto, zera).

## Tempo do clique ao corpo (mock em dev server, sem IPC/rede; não vale como velocidade do app)
texto 48-58 ms; HTML 80-113 ms; 22 (1,8 MB) 164-184 ms.

## Console / CSP
Só o 03: bloqueio da imagem remota pela CSP (esperado). Nos demais, nenhum erro nem aviso.

## Controle
Mensagem "Planta e orçamento" do mock abre nos 3 modos com a injeção (prints/00-controle-mock-*.png). Os 23 .eml parsearam.
