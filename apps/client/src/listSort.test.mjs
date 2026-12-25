// Rodar: pnpm --filter client test (Node 22.18+ lê .ts direto).
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SORT, compareBy, encodeSort, isDefaultSort, parseSort, sortParam, subjectKey } from "./listSort.ts";

const msg = (id, o = {}) => ({ id, from_name: "", from_addr: "x@x", subject: "", date: id, size: 0, pinned: false, ...o });
const order = (list, sort) => [...list].sort(compareBy(sort)).map((m) => m.id);

test("o padrão não manda nada ao backend e valor inválido volta ao padrão", () => {
  assert.equal(sortParam(DEFAULT_SORT), undefined);
  assert.ok(isDefaultSort(parseSort(undefined)));
  assert.ok(isDefaultSort(parseSort("lixo:asc")));
  assert.equal(sortParam(parseSort("sender:asc")), "sender:asc");
  assert.equal(encodeSort(parseSort("size:desc")), "size:desc");
});

test("assunto ignora Re:/Enc:, maiúsculas e acento", () => {
  assert.equal(subjectKey("RE: re: Enc: Árvore  Grande"), "arvore grande");
  assert.equal(subjectKey(""), "");
});

test("remetente sem acento nem caixa; sem nome vale o endereço; direção inverte", () => {
  const l = [msg(1, { from_name: "zélia" }), msg(2, { from_name: "Ângela" }), msg(3, { from_name: "ALICE" }), msg(4, { from_addr: "beto@x" })];
  assert.deepEqual(order(l, { key: "sender", desc: false }), [3, 2, 4, 1]);
  assert.deepEqual(order(l, { key: "sender", desc: true }), [1, 4, 2, 3]);
});

test("tamanho: maior primeiro; fixadas no topo em qualquer ordem; empate pelo id", () => {
  const l = [msg(1, { size: 10 }), msg(2, { size: 900 }), msg(3, { size: 10, pinned: true }), msg(4, { size: 0 })];
  assert.deepEqual(order(l, { key: "size", desc: true }), [3, 2, 1, 4]);
  assert.deepEqual(order(l, { key: "size", desc: false }), [3, 4, 1, 2]);
});
