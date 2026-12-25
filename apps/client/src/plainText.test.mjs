import assert from "node:assert/strict";
import { test } from "node:test";
import { linkParts } from "./bubbleText.ts";
import { parseText } from "./plainText.ts";

const kinds = (blocks) => blocks.map((b) => (b.kind === "quote" ? { quote: kinds(b.blocks) } : b.kind));
const urls = (text) => linkParts(text).filter((p) => typeof p !== "string").map((p) => p.url ?? p.email);

test("links: parênteses, pontuação no fim, <…> e www", () => {
  assert.deepEqual(urls("(ver https://x.com/a) e https://pt.wikipedia.org/wiki/A_(b)."), ["https://x.com/a", "https://pt.wikipedia.org/wiki/A_(b)"]);
  assert.deepEqual(urls("<https://x.com/a>, www.x.com/mapa, fim@x.com.br."), ["https://x.com/a", "www.x.com/mapa", "fim@x.com.br"]);
  assert.deepEqual(urls("javascript:alert(1) file:///etc/passwd"), []);
});

test("pontuação antes do e-mail fica no texto; teto de links vale para o e-mail inteiro", () => {
  assert.deepEqual(linkParts("E-mail ...ana@x.com -bia@x.com ..@x.com"), ["E-mail ...", { email: "ana@x.com" }, " -", { email: "bia@x.com" }, " ..@x.com"]);
  const { blocks } = parseText(`${"a".repeat(150_000)}\n\n${"b".repeat(150_000)}\n\nwww.x.com`);
  assert.deepEqual(blocks.map((b) => !!b.plain), [false, true, true]);
});

test("citação aninhada, com linha em branco no meio, e assinatura", () => {
  const t = parseText("oi\n\n> um\n\n>> dois\n\nfim\n\n-- \nAna\nExemplo");
  assert.deepEqual(kinds(t.blocks), ["text", { quote: ["text", { quote: ["text"] }] }, "text", "sig"]);
});

test("`fresh` do núcleo recolhe a citação final, inclusive sem `>`", () => {
  const t = parseText("Pode ser.\r\n\r\nDe: Bia\r\nEnviado: ontem\r\nAssunto: x\r\n\r\ntexto antigo", "Pode ser.");
  assert.deepEqual(kinds(t.blocks), ["text"]);
  assert.match(t.tail[0].text, /^De: Bia/);
  // `fresh` que não é o começo do corpo não corta nada.
  assert.equal(parseText("abc", "zzz").tail.length, 0);
});

test("colunas alinhadas por espaços; espaço duplo depois de ponto não conta", () => {
  assert.deepEqual(kinds(parseText("Extrato:\nDATA    VALOR\n-----\n  TOTAL    10\nObrigado").blocks), ["text", "cols", "text"]);
  assert.deepEqual(kinds(parseText("Olá.  Tudo bem?\nSim.  Até.").blocks), ["text"]);
});

test("1 MB de texto hostil é linear", () => {
  const t0 = performance.now();
  for (const text of ["a.".repeat(500_000), "a\n\n".repeat(330_000), ">".repeat(1_000_000), "> a\n\nb\n\n".repeat(100_000), "x ".repeat(500_000)]) {
    const t = parseText(text);
    for (const b of t.blocks) if (b.kind === "text") linkParts(b.text);
    assert.ok(t.blocks.length < 7000);
  }
  assert.ok(performance.now() - t0 < 5000);
});
