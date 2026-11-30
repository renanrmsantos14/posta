// Rodar: pnpm --filter client test (Node 22.18+ lê .ts direto). Textos fictícios.
import test from "node:test";
import assert from "node:assert/strict";
import { dropImageMarks, freshImages, linkParts, splitSignatures } from "./bubbleText.ts";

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

const img = (src) => `<p>texto</p><img width="120" src="${src}" alt="">`;
const LOGO = "data:image/png;base64,TE9HTw==";
const FOTO = "data:image/jpeg;base64," + "A".repeat(50_000);
const PRINT = "data:image/png;base64,UFJJTlQ=";

test("imagem embutida aparece só onde é nova; citação e logo repetido ficam de fora", () => {
  const r = freshImages([
    { id: 1, from: "rafael@vistoria.exemplo.com.br", html: img(FOTO) + img(PRINT) + img(LOGO) },
    { id: 2, from: "renan@exemplo.com", html: "<blockquote>" + img(FOTO) + img(LOGO) + "</blockquote>" },
    { id: 3, from: "Rafael@Vistoria.exemplo.com.br", html: `<p>laudo</p><img src='${LOGO}'><blockquote>${img(PRINT)}</blockquote>` },
  ]);
  assert.deepEqual(r.get(1), [FOTO, PRINT], "foto e print novos ficam (o print pequeno citado depois pelo Rafael não vira logo); logo repetido sai");
  assert.deepEqual(r.get(2), [], "imagens citadas não repetem");
  assert.deepEqual(r.get(3), []);
});

test("foto grande repetida pelo mesmo remetente não é tratada como logo; Outlook cita sem blockquote", () => {
  const r = freshImages([
    { id: 1, from: "a@x.exemplo", html: img(FOTO) + img(PRINT) },
    { id: 2, from: "a@x.exemplo", html: `<p>de novo</p>${img(FOTO)}<div id="divRplyFwdMsg">De: a@x</div>${img(PRINT)}` },
  ]);
  assert.deepEqual(r.get(1), [FOTO, PRINT]);
  assert.deepEqual(r.get(2), []);
});

test("imagem remota não entra nas bolhas", () => {
  assert.deepEqual(freshImages([{ id: 1, from: "a@x", html: '<img src="https://exemplo.com/a.png">' }]).get(1), []);
});

test("marcador de imagem do Gmail e do Outlook sai do texto", () => {
  assert.equal(dropImageMarks("Oi!\n[image: foto.jpg]\nAbraço\n[cid:image001.png@01DA1234.5678]"), "Oi!\nAbraço\n");
  assert.equal(dropImageMarks("Veja [image: x] no meio"), "Veja [image: x] no meio", "só a linha inteira é marcador");
});

test("links e e-mails viram partes clicáveis, sem a pontuação do fim", () => {
  assert.deepEqual(linkParts("Veja https://exemplo.com/a?b=1. Ou escreva para ana@exemplo.com.br, ok?"), [
    "Veja ", { url: "https://exemplo.com/a?b=1" }, ". Ou escreva para ", { email: "ana@exemplo.com.br" }, ", ok?",
  ]);
  assert.deepEqual(linkParts("sem link"), ["sem link"]);
});

test("imagem só da citação não aparece como nova, mesmo sem a original carregada; data-src fica de fora", () => {
  const foto = "data:image/png;base64,FOTO";
  const out = freshImages([{ id: 2, from: "eu@x.com", html: `<p>Ok</p><blockquote>${img(foto)}</blockquote>` }]);
  assert.deepEqual(out.get(2), []);
  const lazy = freshImages([{ id: 3, from: "a@x.com", html: `<img data-src="data:image/gif;base64,R0lG" src="https://x.com/a.png">` }]);
  assert.deepEqual(lazy.get(3), []);
});

test("parêntese que fecha o do próprio endereço fica no link", () => {
  assert.deepEqual(linkParts("Veja https://pt.wikipedia.org/wiki/Foo_(bar) (e https://x.com)."), [
    "Veja ", { url: "https://pt.wikipedia.org/wiki/Foo_(bar)" }, " (e ", { url: "https://x.com" }, ").",
  ]);
});
