// Rodar: pnpm --filter client test. Só o que não precisa de navegador: a limpeza de estilos e o texto em HTML.
// A limpeza do HTML inteiro (sanitizeHtml) usa o DOM e é conferida no app (skill verificar-ui-editor).
import test from "node:test";
import assert from "node:assert/strict";
import { cleanStyle, escapeHtml, textToHtml } from "./richtext.ts";

test("mantém a formatação que o editor e os clientes de e-mail usam", () => {
  const kept = cleanStyle("color: #C00000; font-size: 14pt; font-family: Calibri, Arial, sans-serif; text-align: center; background-color: rgb(255, 255, 0)");
  assert.equal(kept, "color:#C00000;font-size:14pt;font-family:Calibri, Arial, sans-serif;text-align:center;background-color:rgb(255, 255, 0)");
  assert.equal(cleanStyle("border: 1px solid #BFBFBF; padding: 4px 8px; width: 120px !important"), "border:1px solid #BFBFBF;padding:4px 8px;width:120px");
});

test("tira o que carrega recurso externo, roda código ou tira o conteúdo do lugar", () => {
  for (const bad of [
    "background: url(https://exemplo.com/pixel.gif)",
    "background-image: url('https://exemplo.com/x.png')",
    "width: expression(alert(1))",
    "color: red; behavior: url(x.htc)",
    "position: fixed; top: 0; left: 0",
    "color: var(--blue)",
    "font-family: x; } body { display: none",
    "content: attr(data-x)",
    "background: image-set('x.png' 1x)",
    "color: red /* x */",
    "-moz-binding: url(x.xml)",
  ]) {
    const out = cleanStyle(bad);
    assert.ok(!/url|expression|position|var\(|[{}]|attr\(|image-set|\/\*|binding|behavior/i.test(out), `"${bad}" virou "${out}"`);
  }
  assert.equal(cleanStyle("position: absolute"), "");
  assert.equal(cleanStyle(""), "");
});

test("uma declaração ruim não derruba as boas", () => {
  assert.equal(cleanStyle("color: red; background: url(x); font-weight: bold"), "color:red;font-weight:bold");
  assert.equal(cleanStyle("margin: 0 -40px; margin-left: 8px; display: none; display: inline-block"), "margin-left:8px;display:inline-block");
});

test("texto simples vira um bloco por linha, escapado", () => {
  assert.equal(textToHtml("a <b>\n\nc & d"), "<div>a &lt;b&gt;</div><div><br></div><div>c &amp; d</div>");
  assert.equal(escapeHtml('"x"'), "&quot;x&quot;");
});
