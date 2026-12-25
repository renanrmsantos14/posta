// Rodar: pnpm --filter client test.
import test from "node:test";
import assert from "node:assert/strict";
import { contrastRatio, cssHex, fitAccent } from "./themes.ts";

test("cor lida do CSS vira #rrggbb, curta (como o build de produção entrega) ou longa", () => {
  assert.equal(cssHex("#fff"), "#ffffff");
  assert.equal(cssHex(" #1A2 "), "#11aa22");
  assert.equal(cssHex("#F1F0EC"), "#f1f0ec");
  for (const v of ["", "rgb(0 0 0)", "#ffff", "red"]) assert.equal(cssHex(v), "");
});

test("destaque próprio sobre as cores de um tema lido do CSS sai válido e com o contraste pedido", () => {
  for (const [surface, selected, text, min] of [["#fff", "#eee", "#111", 4.5], ["#000", "#222", "#fff", 7], ["#ffffff", "#f1f0ec", "#2f3437", 4.5]]) {
    const s = cssHex(surface), a = fitAccent("#d9480f", s, cssHex(selected), cssHex(text), min);
    for (const c of [a.blue, a.blueBg, a.onBlue]) assert.match(c, /^#[0-9a-f]{6}$/);
    assert.ok(contrastRatio(a.blue, s) >= min, `${a.blue} sobre ${s}`);
  }
});
