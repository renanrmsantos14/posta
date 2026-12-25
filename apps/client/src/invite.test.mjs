import assert from "node:assert/strict";
import { test } from "node:test";
import { inviteWhen, repeatsInvite } from "./invite.ts";

const sp = "America/Sao_Paulo";
const when = (start, end, tzid, all_day = false) => inviteWhen({ start, end, tzid, all_day }, sp);

test("UTC e nome IANA viram hora local", () => {
  const utc = when("2027-01-12T13:00:00", "2027-01-12T14:00:00", "UTC");
  assert.equal(utc.text, "ter., 12 de jan. de 2027 · 10:00 às 11:00, horário de Brasília");
  assert.deepEqual([utc.day, utc.month], ["12", "jan"]);
  assert.match(when("2027-01-12T13:00:00", null, "Europe/Lisbon").text, /· 10:00, horário de Brasília$/);
});

test("fuso com nome do Windows (Outlook) vira hora local; o desconhecido fica na hora de parede, com o nome ao lado", () => {
  assert.equal(when("2027-01-12T10:00:00", "2027-01-12T11:00:00", "E. South America Standard Time").text,
    "ter., 12 de jan. de 2027 · 10:00 às 11:00, horário de Brasília");
  assert.match(when("2027-01-12T10:00:00", "2027-01-12T11:00:00", "Pacific Standard Time").text, /· 15:00 às 16:00, horário de Brasília$/);
  assert.equal(when("2027-01-12T10:00:00", "2027-01-12T11:00:00", "Customized Time Zone").text,
    "ter., 12 de jan. de 2027 · 10:00 às 11:00, Customized Time Zone");
});

test("hora local, dia inteiro (fim exclusivo), virada de dia e data ruim", () => {
  assert.equal(when("2027-01-12T10:00:00", null, null).text, "ter., 12 de jan. de 2027 · 10:00");
  assert.equal(when("2027-01-12T00:00:00", "2027-01-13T00:00:00", null, true).text, "ter., 12 de jan. de 2027 · dia inteiro");
  assert.equal(when("2027-01-12T00:00:00", "2027-01-15T00:00:00", null, true).text, "ter., 12 de jan. de 2027 até qui., 14 de jan. de 2027 · dia inteiro");
  assert.match(when("2027-01-12T22:00:00", "2027-01-13T01:00:00", null).text, /22:00 até qua\., 13 de jan\. de 2027, 01:00$/);
  assert.equal(when("amanhã", null, null), null);
});

test("só o e-mail automático do Google Agenda repete o cartão", () => {
  const rsvp = '<a href="https://calendar.google.com/calendar/event?action=RESPOND&amp;eid=x&amp;rst=1">Sim</a>';
  const mail = (body_html, method = "REQUEST", fresh = null, subject = "Convite: Reunião", inner = undefined, simple = true) =>
    repeatsInvite({ subject, body_html, fresh, extras: { invite: { method, simple }, inner } });
  assert.equal(mail(rsvp), true);
  assert.equal(mail("<p>Pauta: orçamento</p>"), false, "convite do Outlook com texto da pessoa");
  assert.equal(mail(rsvp, "REPLY"), false);
  assert.equal(mail(rsvp, "REQUEST", null, "Convite: Reunião", undefined, false), false, "recorrente ou atualizado");
  assert.equal(mail(rsvp, "CANCEL"), false, "o cancelamento pode trazer um recado");
  assert.equal(mail(`<p>Consegue ir?</p><div class="gmail_quote">${rsvp}</div>`), false, "encaminhado com recado");
  assert.equal(mail(rsvp, "REQUEST", "Consegue ir?"), false);
  assert.equal(repeatsInvite({ subject: "Convite", body_html: rsvp, fresh: null }), false, "sem cartão");
  for (const s of ["Fwd: Convite: Reunião", "ENC: Convite: Reunião", "Re: Convite: Reunião"]) {
    assert.equal(mail(`<p>Consegue ir?</p>${rsvp}`, "REQUEST", null, s), false, s);
  }
  assert.equal(mail(rsvp, "REQUEST", null, "Convite: Reunião", [{}]), false, "mensagem encaminhada dentro");
});

test("HTML hostil não trava o reconhecimento do convite", () => {
  const body_html = "calendar.google.com/calendar/".repeat(16_000);
  const t = performance.now();
  assert.equal(repeatsInvite({ subject: "Convite", body_html, fresh: null, extras: { invite: { method: "REQUEST", simple: true } } }), false);
  assert.ok(performance.now() - t < 2000);
});
