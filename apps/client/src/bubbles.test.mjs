// Rodar: pnpm --filter client test (Node 22.18+ lê .ts direto). Textos fictícios.
import test from "node:test";
import assert from "node:assert/strict";
import { splitSignatures } from "./bubbles.ts";

const SIG = "Fernanda Lopes\nCoordenação de Eventos · Aurora Eventos\n(11) 5555-0100";
const msg = (id, from, text) => ({ id, from, text });

test("assinatura repetida pelo mesmo remetente fica recolhida", () => {
  const r = splitSignatures([
    msg(1, "fernanda@aurora.exemplo.com.br", `Bom dia! Preciso de uma cotação.\n\n${SIG}`),
    msg(2, "contato@betinhos.exemplo.com.br", "Temos, sim.\n\nEquipe Betinhos"),
    msg(3, "Fernanda@Aurora.exemplo.com.br", `Ótimo, pode reservar.\n\n${SIG}\n`),
  ]);
  assert.deepEqual(r.get(1), { body: "Bom dia! Preciso de uma cotação.", sig: SIG });
  assert.deepEqual(r.get(3), { body: "Ótimo, pode reservar.", sig: SIG });
  assert.equal(r.get(2).sig, "", "remetente com uma mensagem só: nada recolhido");
});

test("fim em comum com outro remetente não conta", () => {
  const r = splitSignatures([msg(1, "a@x.com", `Oi.\n\n${SIG}`), msg(2, "b@x.com", `Olá.\n\n${SIG}`)]);
  assert.equal(r.get(1).sig, "");
  assert.equal(r.get(2).sig, "");
});

test("uma linha em comum (\"Abraço\") não é assinatura", () => {
  const r = splitSignatures([msg(1, "a@x.com", "Pode ser.\n\nAbraço"), msg(2, "a@x.com", "Fechado.\n\nAbraço")]);
  assert.equal(r.get(1).sig, "");
});

test("mensagem que é só a assinatura continua inteira", () => {
  const r = splitSignatures([msg(1, "a@x.com", SIG), msg(2, "a@x.com", `Segue.\n\n${SIG}`)]);
  assert.deepEqual(r.get(1), { body: SIG, sig: "" });
  assert.equal(r.get(2).body, "Segue.");
});

test("mensagens iguais do mesmo remetente não somem", () => {
  const t = "Confirmado.\nAté amanhã.";
  const r = splitSignatures([msg(1, "a@x.com", t), msg(2, "a@x.com", t)]);
  assert.deepEqual(r.get(1), { body: t, sig: "" });
});

test("o separador \"--\" vai junto da assinatura", () => {
  const r = splitSignatures([msg(1, "a@x.com", `Ok.\n-- \n${SIG}`), msg(2, "a@x.com", `Certo.\n\n--\n${SIG}`)]);
  assert.deepEqual(r.get(1), { body: "Ok.", sig: `-- \n${SIG}` });
  assert.deepEqual(r.get(2), { body: "Certo.", sig: `--\n${SIG}` });
});
