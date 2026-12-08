// Rodar: pnpm --filter client test.
import test from "node:test";
import assert from "node:assert/strict";
import { defaultSignature, legacyAccount, parseSignatures, serializeSignatures, sigDefaults, signatureBlock, signaturesFor } from "./signatures.ts";

const A = "ana@exemplo.com", B = "bia@exemplo.com";
const LIST = [
  { id: "s1", name: "Completa", html: "<div><b>Ana</b></div>", account: A },
  { id: "s2", name: "Curta", html: "Abraço, Ana", account: "" },
  { id: "s3", name: "Da Bia", html: "<div>Bia</div>", account: B },
];

test("lista gravada: ignora entradas quebradas e ids repetidos", () => {
  const raw = JSON.stringify([...LIST, null, { name: "sem id" }, { id: "s1", name: "repetida" }, { id: "s4" }]);
  const list = parseSignatures({ signatures: raw });
  assert.deepEqual(list.map((s) => s.id), ["s1", "s2", "s3", "s4"]);
  assert.deepEqual(list[3], { id: "s4", name: "", html: "", account: "" });
  assert.deepEqual(parseSignatures({ signatures: "{quebrado" }), []);
  assert.deepEqual(parseSignatures({}), []);
});

test("assinatura antiga de texto vira uma assinatura da conta, com o texto escapado", () => {
  const list = parseSignatures({ [`signature:${A}`]: "Ana <Diretora>\n\nTel. 5555", [`signature:${B}`]: "   " });
  assert.equal(list.length, 1);
  assert.equal(list[0].id, `legacy-${A}`);
  assert.equal(list[0].account, A);
  assert.equal(list[0].html, "<div>Ana &lt;Diretora&gt;</div><div><br></div><div>Tel. 5555</div>");
  assert.equal(legacyAccount(list[0].id), A);
  assert.equal(legacyAccount("s1"), null);
});

test("a antiga já editada (está na lista) não volta em dobro", () => {
  const settings = { signatures: serializeSignatures([{ id: `legacy-${A}`, name: "Nova", html: "<div>Nova</div>", account: A }]), [`signature:${A}`]: "Velha" };
  const list = parseSignatures(settings);
  assert.equal(list.length, 1);
  assert.equal(list[0].html, "<div>Nova</div>");
});

test("cada conta vê as dela primeiro e depois as de todas as contas", () => {
  assert.deepEqual(signaturesFor(LIST, A).map((s) => s.id), ["s1", "s2"]);
  assert.deepEqual(signaturesFor(LIST, B).map((s) => s.id), ["s3", "s2"]);
  assert.deepEqual(signaturesFor(LIST, "outra").map((s) => s.id), ["s2"]);
});

test("padrões: sem escolha vale a primeira da conta; escolha gravada vale; excluída ou de outra conta vira nenhuma", () => {
  assert.deepEqual(sigDefaults({}, A, LIST), { fresh: "s1", reply: "s1" });
  assert.deepEqual(sigDefaults({}, A, []), { fresh: "", reply: "" });
  assert.deepEqual(sigDefaults({ [`sigdef:${A}`]: JSON.stringify({ fresh: "s2", reply: "" }) }, A, LIST), { fresh: "s2", reply: "" });
  assert.deepEqual(sigDefaults({ [`sigdef:${A}`]: JSON.stringify({ fresh: "sumiu", reply: "s3" }) }, A, LIST), { fresh: "", reply: "" });
  assert.deepEqual(sigDefaults({ [`sigdef:${A}`]: "{quebrado" }, A, LIST), { fresh: "s1", reply: "s1" });
});

test("assinatura padrão por caso", () => {
  const settings = { signatures: serializeSignatures(LIST), [`sigdef:${A}`]: JSON.stringify({ fresh: "s1", reply: "s2" }) };
  assert.equal(defaultSignature(settings, A, "fresh")?.id, "s1");
  assert.equal(defaultSignature(settings, A, "reply")?.id, "s2");
  assert.equal(defaultSignature(settings, B, "reply")?.id, "s3");
  assert.equal(defaultSignature({ ...settings, [`sigdef:${B}`]: JSON.stringify({ fresh: "", reply: "" }) }, B, "fresh"), undefined);
});

test("bloco da assinatura: marca a classe e embrulha o que não começa por bloco", () => {
  assert.equal(signatureBlock("<div>Ana</div>"), '<div class="posta-signature"><div>Ana</div></div>');
  assert.equal(signatureBlock("Abraço, <b>Ana</b>"), '<div class="posta-signature"><div>Abraço, <b>Ana</b></div></div>');
  assert.equal(signatureBlock('<table><tbody><tr><td>x</td></tr></tbody></table>'), '<div class="posta-signature"><table><tbody><tr><td>x</td></tr></tbody></table></div>');
  assert.equal(signatureBlock("  "), "");
});
