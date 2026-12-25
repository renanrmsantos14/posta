import assert from "node:assert/strict";
import { test } from "node:test";
import { inviteWhen } from "./invite.ts";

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
