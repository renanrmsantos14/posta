// Rodar: pnpm --filter client test.
import test from "node:test";
import assert from "node:assert/strict";
import { parseMailto } from "./mailto.ts";

test("só o endereço", () => {
  assert.deepEqual(parseMailto("mailto:financeiro@betinhos.com.br"), { to: "financeiro@betinhos.com.br", cc: "", bcc: "", subject: "", body: "" });
});

test("assunto, corpo, cópias e endereço com +", () => {
  const m = parseMailto("MAILTO:a+x@b.com?to=c@d.com&cc=e@f.com&subject=Ol%C3%A1+1&body=um%0D%0Adois%3D2");
  assert.deepEqual(m, { to: "a+x@b.com, c@d.com", cc: "e@f.com", bcc: "", subject: "Olá+1", body: "um\ndois=2" });
});

test("escape inválido não quebra", () => {
  assert.equal(parseMailto("mailto:a@b.com?subject=100%").subject, "100%");
  assert.equal(parseMailto("mailto:a@b.com?subject=100%%20ok").subject, "100% ok");
  assert.equal(parseMailto("mailto:a@b.com?subject=Or%E7amento%20novo").subject, "Orçamento novo");
});
