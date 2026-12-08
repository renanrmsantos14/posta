// Rodar: pnpm --filter client test. Condições novas das regras (corpo, tamanho, importância) e a ação encaminhar.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// productivity.ts reexporta "./when" sem extensão (o bundler resolve; o Node não): ensina o Node a tentar ".ts".
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, next) {
  try { return await next(s, c); } catch (e) { if (s.startsWith(".") && !/\\.\\w+$/.test(s)) return next(s + ".ts", c); throw e; }
}`));
const { newRule, parseRules, parseSize, planFor, ruleIssues, ruleMatches, ruleReady, splitSize, describeRule, validForwardAddress } = await import("./productivity.ts");

const MB = 1024 * 1024;
const msg = (change = {}) => ({
  from_name: "Banco Itaú", from_addr: "avisos@itau.com.br", subject: "Fatura", to_addrs: "eu@x.com", cc_addrs: "", hasAttachment: false,
  size: 2 * MB, importance: 0, body: "Segue o BOLETO em anexo. Vencimento amanhã.", ...change,
});
const rule = (conditions, actions = [{ kind: "read", arg: "" }], change = {}) => newRule({ conditions, actions, ...change });
const ctx = { folders: [], categories: [] };

test("corpo contém: sem acento e sem caixa, e só com o corpo baixado", () => {
  const r = rule([{ field: "body", value: "VENCIMENTO AMANHA" }]);
  assert.ok(ruleMatches(r, msg()));
  assert.ok(ruleMatches(rule([{ field: "body", value: "boleto" }]), msg()));
  assert.ok(!ruleMatches(rule([{ field: "body", value: "pix" }]), msg()), "sem a palavra");
  assert.ok(!ruleMatches(rule([{ field: "body", value: "boleto" }]), msg({ body: null })), "corpo não baixado");
  assert.ok(!ruleMatches(rule([{ field: "subject", value: "boleto" }]), msg()), "assunto não é corpo");
  assert.ok(!ruleReady(rule([{ field: "body", value: "  " }])), "vazio = incompleta");
});

test("tamanho maior/menor que, com unidade; 0 = não preenchido", () => {
  const gt = rule([{ field: "size_gt", value: "5 MB" }]);
  assert.ok(ruleMatches(gt, msg({ size: 5 * MB + 1 })) && !ruleMatches(gt, msg({ size: 5 * MB })) && !ruleMatches(gt, msg()));
  const lt = rule([{ field: "size_lt", value: "500 KB" }]);
  assert.ok(ruleMatches(lt, msg({ size: 1000 })) && !ruleMatches(lt, msg({ size: MB })));
  assert.ok(!ruleMatches(gt, msg({ size: 0 })) && !ruleMatches(lt, msg({ size: 0 })));
  assert.deepEqual([parseSize("1,5 MB"), parseSize("2g"), parseSize("1048576"), parseSize("10 KiB"), parseSize(""), parseSize("5 xx"), parseSize("-1 MB")], [1572864, 2 * 1024 ** 3, 1048576, 10240, null, null, null]);
  assert.ok(!ruleReady(rule([{ field: "size_gt", value: "muito" }])) && !ruleReady(rule([{ field: "size_gt", value: "0 MB" }])));
  assert.deepEqual([splitSize("5 MB"), splitSize("500 KB"), splitSize(""), splitSize("1,5mb")], [{ n: "5", unit: "MB" }, { n: "500", unit: "KB" }, { n: "", unit: "MB" }, { n: "1,5", unit: "MB" }]);
});

test("importância alta ou baixa", () => {
  const high = rule([{ field: "importance", value: "high" }], [{ kind: "star", arg: "" }]);
  assert.ok(ruleMatches(high, msg({ importance: 1 })) && !ruleMatches(high, msg()) && !ruleMatches(high, msg({ importance: -1 })));
  const low = rule([{ field: "importance", value: "low" }]);
  assert.ok(ruleMatches(low, msg({ importance: -1 })) && !ruleMatches(low, msg({ importance: 1 })));
  assert.ok(!ruleReady(rule([{ field: "importance", value: "" }])));
  assert.equal(planFor([high], msg({ importance: 1 })).star, true);
  assert.equal(planFor([high], msg()).star, false);
});

test("encaminhar: endereço válido, plano sem repetir, e parar impede o resto", () => {
  for (const ok of ["a@b.com", "a.b+c@sub.dominio.com.br"]) assert.ok(validForwardAddress(ok), ok);
  for (const bad of ["", "a@b", "@b.com", "a@@b.com", "a b@c.com", "a@b..com", "a@.com", "<a@b.com>", "a@b.com;c@d.com", "Nome <a@b.com>"]) assert.ok(!validForwardAddress(bad), bad);
  const fwd = rule([{ field: "from", value: "itau" }], [{ kind: "forward", arg: "Chefe@Y.com" }, { kind: "forward", arg: "chefe@y.com" }]);
  assert.deepEqual(planFor([fwd], msg()).forward, ["chefe@y.com"]);
  assert.ok(!ruleReady(rule([{ field: "from", value: "itau" }], [{ kind: "forward", arg: "sem-arroba" }])), "endereço inválido bloqueia salvar");
  assert.ok(!ruleReady(rule([{ field: "from", value: "itau" }], [{ kind: "forward", arg: "" }])));
  const stop = rule([{ field: "from", value: "itau" }], [{ kind: "read", arg: "" }], { stop: true });
  assert.deepEqual(planFor([stop, fwd], msg()).forward, []);
});

test("avisos: encaminhar inválido, tamanho coberto por regra acima", () => {
  const bad = rule([{ field: "from", value: "itau" }], [{ kind: "forward", arg: "x@" }]);
  assert.match(ruleIssues([bad], ctx).get(bad.id)[0], /inválido/);
  const ok = rule([{ field: "from", value: "itau" }], [{ kind: "forward", arg: "a@b.com" }]);
  assert.equal(ruleIssues([ok], ctx).get(ok.id), undefined, "endereço válido não gera aviso de erro");
  const wide = rule([{ field: "size_gt", value: "1 MB" }], [{ kind: "move", arg: "A" }], { stop: true });
  const narrow = rule([{ field: "size_gt", value: "5 MB" }], [{ kind: "move", arg: "B" }]);
  assert.match(ruleIssues([wide, narrow], { folders: ["A", "B"], categories: [] }).get(narrow.id).join(" "), /Nunca roda/);
  const other = rule([{ field: "size_gt", value: "1 MB" }], [{ kind: "move", arg: "A" }], { stop: true });
  const lt = rule([{ field: "size_lt", value: "5 MB" }], [{ kind: "move", arg: "B" }]);
  assert.equal(ruleIssues([other, lt], { folders: ["A", "B"], categories: [] }).get(lt.id), undefined, "maior e menor não se cobrem");
});

test("descrição e regra antiga sem os campos novos", () => {
  assert.equal(describeRule(rule([{ field: "size_gt", value: "5 MB" }, { field: "importance", value: "high" }, { field: "body", value: "boleto" }], [{ kind: "forward", arg: "a@b.com" }])),
    "Tamanho maior que 5 MB e Importância alta e Corpo contém “boleto” → encaminhar para a@b.com");
  const old = parseRules('[{"id":"1","field":"subject","contains":"fatura","action":"move","arg":"X"}]');
  assert.equal(old.length, 1);
  assert.ok(ruleMatches(old[0], msg({ subject: "Fatura de novembro", size: undefined, importance: undefined, body: undefined })));
});
