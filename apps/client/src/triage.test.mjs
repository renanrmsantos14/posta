// Rodar: pnpm --filter client test (Node 22.18+ lê .ts direto).
import test from "node:test";
import assert from "node:assert/strict";
import { deckOf, dirOf, FLING_PX, progress, releaseDir, reopen, revisit, settle, skipped, triageKey, unsettle } from "./triage.ts";

const key = (k, mods = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

test("cada gesto tira o cartão da vez e o progresso anda", () => {
  let d = deckOf(["a", "b", "c"]);
  assert.deepEqual(progress(d), { left: 3, handled: 0, ratio: 0 });
  d = settle(d, "archive");
  d = settle(d, "snooze");
  assert.deepEqual(d.queue, ["c"]);
  assert.deepEqual(progress(d), { left: 1, handled: 2, ratio: 2 / 3 });
  d = settle(d, "skip");
  assert.equal(progress(d).left, 0);
  assert.equal(progress(d).ratio, 1);
  assert.equal(settle(d, "archive"), d, "pilha vazia não muda");
});

test("desfazer devolve o último cartão ao topo e diz qual foi o gesto", () => {
  let d = settle(settle(deckOf(["a", "b", "c"]), "archive"), "reply");
  const { deck, last } = unsettle(d);
  assert.deepEqual(last, { item: "b", move: "reply" });
  assert.deepEqual(deck.queue, ["b", "c"]);
  assert.equal(deck.done.length, 1);
  const again = unsettle(unsettle(deck).deck);
  assert.equal(again.last, null, "nada mais para desfazer");
  assert.deepEqual(again.deck.queue, ["a", "b", "c"]);
});

test("pilha vazia: caixa zerada; com puladas, nova volta só com elas", () => {
  let d = deckOf(["a", "b", "c", "d"]);
  d = settle(d, "skip");
  d = settle(d, "archive");
  d = settle(d, "skip");
  d = settle(d, "snooze");
  assert.deepEqual(skipped(d), ["a", "c"]);
  const r = revisit(d);
  assert.deepEqual(r.queue, ["a", "c"]);
  assert.equal(r.total, 2);
  assert.equal(r.done.length, 0);
  const zero = settle(settle(deckOf(["x", "y"]), "archive"), "archive");
  assert.deepEqual(skipped(zero), []);
});

test("direção dominante do arrasto", () => {
  assert.equal(dirOf(-40, 10), "left");
  assert.equal(dirOf(40, -10), "right");
  assert.equal(dirOf(5, -60), "up");
  assert.equal(dirOf(2, 30), "down");
  assert.equal(dirOf(4, 3, 8), null, "perto do centro não decide");
});

test("soltar: distância ou peteleco disparam; arrasto curto e lento volta", () => {
  assert.equal(releaseDir(-FLING_PX, 0), "left");
  assert.equal(releaseDir(0, -(FLING_PX + 1)), "up");
  assert.equal(releaseDir(60, 5), null, "curto e lento volta ao lugar");
  assert.equal(releaseDir(40, 5, 0.9, 0), "right", "peteleco rápido vale");
  assert.equal(releaseDir(10, 2, 2, 0), null, "toque com tremida não vale");
  assert.equal(releaseDir(0, 0), null);
});

test("teclas: setas, letras, desfazer, fechar e campo de resposta", () => {
  assert.equal(triageKey(key("ArrowLeft"), false), "archive");
  assert.equal(triageKey(key("ArrowRight"), false), "snooze");
  assert.equal(triageKey(key("ArrowUp"), false), "reply");
  assert.equal(triageKey(key("ArrowDown"), false), "skip");
  assert.equal(triageKey(key("e"), false), "archive");
  assert.equal(triageKey(key("E"), false), "archive");
  assert.equal(triageKey(key("z"), false), "undo");
  assert.equal(triageKey(key("z", { ctrlKey: true }), false), "undo");
  assert.equal(triageKey(key("Escape"), false), "close");
  assert.equal(triageKey(key("ArrowLeft", { altKey: true }), false), null);
  assert.equal(triageKey(key("ArrowLeft", { shiftKey: true }), false), null);
  // Escrevendo a resposta: setas e letras são do campo.
  assert.equal(triageKey(key("ArrowLeft"), true), null);
  assert.equal(triageKey(key("e"), true), null);
  assert.equal(triageKey(key("Enter", { ctrlKey: true }), true), "send");
  assert.equal(triageKey(key("Escape"), true), "close");
});

test("servidor recusou: o cartão sai dos feitos e volta ao topo", () => {
  let d = settle(settle(deckOf(["a", "b", "c"]), "archive"), "snooze");
  d = reopen(d, (x) => x === "a");
  assert.deepEqual(d.queue, ["a", "c"]);
  assert.deepEqual(d.done, [{ item: "b", move: "snooze" }]);
  assert.equal(progress(d).handled, 1);
  assert.equal(reopen(d, (x) => x === "a"), d, "segunda recusa do mesmo cartão não duplica");
  assert.equal(reopen(d, (x) => x === "z"), d, "cartão que não está nos feitos: nada muda");
});
