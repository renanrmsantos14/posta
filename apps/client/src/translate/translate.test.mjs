// Rodar: pnpm --filter client test. Divisão e remontagem do HTML para o tradutor, e detecção de idioma (sem o motor).
import test from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "linkedom";
import { apply, applyText, batches, segments, textSegments } from "./segment.ts";
import { detectLang } from "./detect.ts";
import { route } from "./route.ts";

const parse = (html) => new DOMParser().parseFromString(`<html><body>${html}</body></html>`, "text/html");
/** Tradutor de mentira: caixa alta no texto, marcação intacta (como o Bergamot com html:true). */
const fake = (h) => h.replace(/>([^<]*)</g, (_, t) => `>${t.toUpperCase()}<`).replace(/^([^<]+)/, (t) => t.toUpperCase()).replace(/([^>]+)$/, (t) => t.toUpperCase());

const EMAIL = `<div style="font-family:Arial"><p>Hi <b>Renan</b>, see <a href="https://ex.com/q?a=1&amp;b=2">the quote</a>.</p>` +
  `<table><tr><td>Total</td><td style="text-align:right">€ 1,240</td></tr></table>` +
  `<p>Best,<br>John<br><span style="color:#777">Northwind</span></p><img src="cid:logo" alt="Logo"><style>p{color:red}</style><pre>code here</pre></div>`;

test("divide em trechos de texto com a marcação em linha, sem estilos, código nem números soltos", () => {
  const doc = parse(EMAIL);
  // O linkedom não escapa "&" em atributos (o navegador escapa): normaliza para comparar.
  const segs = segments(doc.body).map((s) => s.html.replace(/&(?!amp;)/g, "&amp;"));
  assert.deepEqual(segs, [
    `Hi <b>Renan</b>, see <a href="https://ex.com/q?a=1&amp;b=2">the quote</a>.`,
    "Total",
    "Best,",
    "John",
    `<span style="color:#777">Northwind</span>`,
  ]);
});

test("remonta com a tradução e preserva tabela, links, atributos, imagem, estilo e <pre>", () => {
  const doc = parse(EMAIL);
  const segs = segments(doc.body);
  apply(doc, segs, segs.map((s) => fake(s.html)));
  const out = doc.body.innerHTML;
  assert.match(out, /<p>HI <b>RENAN<\/b>, SEE <a href="https:\/\/ex.com\/q\?a=1&(amp;)?b=2">THE QUOTE<\/a>.<\/p>/);
  assert.match(out, /<td>TOTAL<\/td><td style="text-align:right">€ 1,240<\/td>/);
  assert.match(out, /<p>BEST,<br>JOHN<br><span style="color:#777">NORTHWIND<\/span><\/p>/);
  assert.match(out, /<img src="cid:logo" alt="Logo">/);
  assert.match(out, /<style>p\{color:red\}<\/style><pre>code here<\/pre>/);
});

test("trecho sem tradução (lote cancelado) fica como estava", () => {
  const doc = parse(EMAIL);
  const segs = segments(doc.body);
  apply(doc, segs, segs.map((s, i) => (i === 0 ? fake(s.html) : undefined)));
  assert.match(doc.body.innerHTML, /<td>Total<\/td>/);
  assert.match(doc.body.innerHTML, /<p>HI <b>RENAN/);
});

test("elemento em linha com bloco dentro vira contêiner; translate=no e .notranslate ficam de fora", () => {
  const doc = parse(`<a href="#"><div>Click here</div></a><p translate="no">Brand Name</p><span class="x notranslate">ID 42 abc</span><p>Hello</p>`);
  assert.deepEqual(segments(doc.body).map((s) => s.html), ["Click here", "Hello"]);
});

test("e-mail só com imagem não gera trecho", () => {
  assert.equal(segments(parse(`<p><img src="cid:a"></p><table><tr><td><img src="cid:b"></td></tr></table>`).body).length, 0);
});

test("espaços nas bordas voltam em volta da tradução", () => {
  const doc = parse(`<p><b>Note:</b> please reply </p><p>x</p>`);
  const segs = segments(doc.body);
  apply(doc, segs, ["<b>Nota:</b> responda", "x"]);
  assert.equal(doc.body.querySelector("p").innerHTML, "<b>Nota:</b> responda ");
});

test("mensagem longa vai em lotes de até 4000 caracteres, sem perder nem reordenar trechos", () => {
  const html = Array.from({ length: 300 }, (_, i) => `<p>Paragraph number ${i} of a very long newsletter body.</p>`).join("");
  const segs = segments(parse(html).body);
  const groups = batches(segs);
  assert.ok(groups.length > 1);
  assert.ok(groups.every((g) => g.reduce((n, s) => n + s.html.length, 0) <= 4000));
  assert.deepEqual(groups.flat(), segs);
});

test("texto puro: traduz linha a linha e mantém citação, linhas vazias e assinatura", () => {
  const text = "Hola Renan,\n\nTe escribo hoy.\n> Hola Lucía\n>\nLucía";
  const parts = textSegments(text);
  assert.deepEqual(parts.segs.map((s) => s.html), ["Hola Renan,", "Te escribo hoy.", "Hola Lucía", "Lucía"]);
  assert.equal(applyText(parts, ["Olá Renan,", "Escrevo hoje.", "Olá Lucía", "Lucía"]), "Olá Renan,\n\nEscrevo hoje.\n> Olá Lucía\n>\nLucía");
});

test("texto puro com CRLF (como vem do IMAP) não quebra e remonta as linhas", () => {
  const parts = textSegments("Hello Renan,\r\n\r\n> Hi John\r\nJohn\r\n");
  assert.deepEqual(parts.segs.map((s) => s.html), ["Hello Renan,", "Hi John", "John"]);
  assert.equal(applyText(parts, ["Olá Renan,", "Oi John", "John"]), "Olá Renan,\n\n> Oi John\nJohn\n");
});

test("texto puro com < e & volta sem entidades", () => {
  const parts = textSegments("a < b & c");
  assert.equal(parts.segs[0].html, "a &lt; b &amp; c");
  assert.equal(applyText(parts, ["a &lt; b &amp; c traduzido"]), "a < b & c traduzido");
});

test("detecta inglês, espanhol, português e o que não tem pacote", () => {
  assert.equal(detectLang("Hi Renan, please find attached the revised quote for the conference. Let me know if you have any questions."), "en");
  assert.equal(detectLang("Hola Renan, te escribo para confirmar la reserva de los traslados del aeropuerto al hotel. Muchas gracias."), "es");
  assert.equal(detectLang("Oi, Renan! Seguem a planta revisada e o orçamento em anexo. Podemos fechar na segunda?"), "pt");
  assert.equal(detectLang("Bedankt voor je bericht, we nemen zo snel mogelijk contact met je op als het kan."), "nl");
  assert.equal(detectLang("ok"), "");
  assert.deepEqual(route("nl"), []);
  assert.deepEqual(route("en"), ["en-pt"]);
  assert.deepEqual(route("es"), ["es-en", "en-pt"]);
});
