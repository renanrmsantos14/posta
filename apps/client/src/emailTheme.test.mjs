// Rodar: pnpm --filter client test. HTML fictício no formato de cada cliente de e-mail.
import test from "node:test";
import assert from "node:assert/strict";
import { isNearWhite, keepsOwnColors, readableColor } from "./emailTheme.ts";

const GMAIL = `<div dir="ltr">Oi, Júlia! Segue a proposta.<br><br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">Em seg., 2 de nov. de 2026 às 10:00, Ana &lt;ana@exemplo.com&gt; escreveu:<br></div><blockquote class="gmail_quote" style="margin:0px 0px 0px 0.8ex;border-left:1px solid rgb(204,204,204);padding-left:1ex">Pode mandar?</blockquote></div></div>`;
const OUTLOOK = `<html><head><style>p.MsoNormal{margin:0cm;font-size:11.0pt;font-family:"Calibri",sans-serif}</style></head><body lang="PT-BR" link="#0563C1" style="word-wrap:break-word"><div class="WordSection1"><p class="MsoNormal"><span style="color:black">Bom dia, segue o contrato.</span></p><div style="border:none;border-top:solid #E1E1E1 1.0pt;padding:3.0pt 0cm 0cm 0cm"><p class="MsoNormal"><b>De:</b> Carlos</p></div></div></body></html>`;
const APPLE = `<html><body style="word-wrap: break-word; -webkit-nbsp-mode: space;">Combinado, até amanhã.<div><br><blockquote type="cite"><div>Em 3 de nov. de 2026, às 09:12, Bia escreveu:</div></blockquote></div></body></html>`;
const WHITE_TABLE = `<table bgcolor="#FFFFFF" style="background-color:#ffffff"><tr><td>Hello, see the attached quote.</td></tr></table>`;
const NEWSLETTER = `<table width="680" style="background:#f6f3ee"><tr><td>Novidades</td></tr></table>`;
const BUTTON = `<p>Veja <a style="background:#111;color:#fff;padding:10px">as ofertas</a></p>`;
const HERO = `<td background="https://exemplo.com/fundo.jpg">Promo</td>`;
const CSS_BG = `<style>.wrap{background-color:#0b2545}</style><div class="wrap">Relatório</div>`;
const UNKNOWN = `<div style="background:var(--x)">Texto</div>`;

test("respostas de Gmail, Outlook e Apple sem fundo próprio seguem o tema", () => {
  for (const html of [GMAIL, OUTLOOK, APPLE, WHITE_TABLE, "Só texto"]) assert.equal(keepsOwnColors(html), false, html.slice(0, 40));
});

test("fundo colorido, botão escuro, imagem de fundo e fundo no <style> mantêm as cores do e-mail", () => {
  for (const html of [NEWSLETTER, BUTTON, HERO, CSS_BG]) assert.equal(keepsOwnColors(html), true, html.slice(0, 40));
});

test("na dúvida (cor que não sei ler), mantém o cartão claro", () => {
  assert.equal(keepsOwnColors(UNKNOWN), true);
});

test("só fundo branco (ou quase) vira transparente", () => {
  assert.equal(isNearWhite("rgb(255, 255, 255)"), true);
  assert.equal(isNearWhite("rgb(250, 250, 250)"), true);
  assert.equal(isNearWhite("rgba(0, 0, 0, 0)"), false);
  assert.equal(isNearWhite("rgb(255, 230, 230)"), false);
  assert.equal(isNearWhite("rgb(17, 17, 17)"), false);
});

const DARK = { surface: "#1f1f1f", text: "#d4d4d1" };
const ratio = (hex, bg) => {
  const l = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [a, b] = [l(hex), l(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
};

test("preto do Outlook no escuro clareia até ler bem (4,5:1)", () => {
  const out = readableColor("rgb(0, 0, 0)", DARK.surface, DARK.text);
  assert.ok(out && ratio(out, DARK.surface) >= 4.5, out);
});

test("vermelho escuro continua avermelhado depois de clarear", () => {
  const out = readableColor("rgb(139, 0, 0)", DARK.surface, DARK.text);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(out.slice(i, i + 2), 16));
  assert.ok(ratio(out, DARK.surface) >= 4.5 && r > g && r > b, out);
});

test("cor já legível e alto contraste (7:1)", () => {
  assert.equal(readableColor("rgb(212, 212, 209)", DARK.surface, DARK.text), null);
  assert.equal(readableColor("rgb(0, 0, 0)", "#ffffff", "#2f3437"), null);
  const hc = readableColor("rgb(120, 120, 120)", "#000000", "#ffffff", 7);
  assert.ok(hc && ratio(hc, "#000000") >= 7, hc);
});

test("filete cinza-claro (#eee) conta como claro com o limite de borda", () => {
  assert.equal(isNearWhite("rgb(238, 238, 238)"), false);
  assert.equal(isNearWhite("rgb(238, 238, 238)", 200), true);
  assert.equal(isNearWhite("rgb(204, 204, 204)", 200), true);
});
