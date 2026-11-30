// Rodar: pnpm --filter client test (Node 22.18+ lê .ts direto).
import test from "node:test";
import assert from "node:assert/strict";
import { bannerText, brl, daysUntil, dueLabel, formatCode, todayIso } from "./radar.ts";

test("reais", () => {
  assert.equal(brl(128490), "R$ 1.284,90");
  assert.equal(brl(9), "R$ 0,09");
});

test("hoje em São Paulo", () => {
  // 01/12/2026 01:00 UTC ainda é 30/11 em São Paulo.
  assert.equal(todayIso(new Date(Date.UTC(2026, 11, 1, 1))), "2026-11-30");
  assert.equal(daysUntil("2026-12-05", "2026-11-30"), 5);
});

test("vencimento relativo", () => {
  const t = "2026-11-30"; // segunda
  assert.deepEqual(dueLabel("2026-11-30", t), { text: "Vence hoje", tone: "soon" });
  assert.equal(dueLabel("2026-12-01", t).text, "Vence amanhã");
  assert.equal(dueLabel("2026-12-04", t).text, "Vence sexta, 04/12");
  assert.equal(dueLabel("2026-12-20", t).text, "Vence 20/12");
  assert.deepEqual(dueLabel("2026-11-29", t), { text: "Venceu ontem", tone: "late" });
  assert.equal(dueLabel("2026-11-27", t).text, "Venceu há 3 dias");
  assert.equal(dueLabel(null, t).text, "Sem vencimento");
});

test("linha digitável pontuada", () => {
  assert.equal(formatCode("boleto", "34191090080001234567489012345677916510000128490"), "34191.09008 00012.345674 89012.345677 9 16510000128490");
  assert.equal(formatCode("convenio", "8".repeat(48)), "88888888888-8 88888888888-8 88888888888-8 88888888888-8");
});

test("texto da faixa", () => {
  const b = (amount) => ({ amount });
  assert.deepEqual(bannerText({ week: [b(100000), b(28490), b(0)], later: [], week_total: 128490, later_total: 0 }), { label: "A pagar esta semana: 3\u00a0contas", value: "R$ 1.284,90" });
  assert.deepEqual(bannerText({ week: [b(null)], later: [], week_total: 0, later_total: 0 }), { label: "A pagar esta semana: 1\u00a0conta", value: "R$ 0,00 + sem valor" });
  assert.deepEqual(bannerText({ week: [], later: [b(5000)], week_total: 0, later_total: 5000 }), { label: "Nada a pagar esta semana", value: "1\u00a0conta depois" });
});
