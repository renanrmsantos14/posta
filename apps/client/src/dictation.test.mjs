// Rodar: pnpm --filter client test (Node 22.18+ lê .ts direto).
import test from "node:test";
import assert from "node:assert/strict";
import { DICTATION_GAP_MS, dictationPlatform, isDictationShortcut, tooSoon } from "./dictation.ts";

const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Edg/126";
const AND = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126 Mobile";
const LIN = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126";

test("o botão só existe no Windows e no Android do app; Linux e navegador não têm", () => {
  assert.equal(dictationPlatform(WIN, true), "windows");
  assert.equal(dictationPlatform(AND, true), "android");
  assert.equal(dictationPlatform(LIN, true), null);
  assert.equal(dictationPlatform(WIN, false), null); // navegador (pnpm dev) sem simulação
  assert.equal(dictationPlatform(LIN, false), null);
});

test("simulação por URL só vale fora do Tauri", () => {
  assert.equal(dictationPlatform(LIN, false, "windows"), "windows");
  assert.equal(dictationPlatform(LIN, false, "android"), "android");
  assert.equal(dictationPlatform(LIN, false, "mac"), null);
  assert.equal(dictationPlatform(LIN, true, "windows"), null); // no app real, a plataforma é a real
});

const k = (key, o = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, ...o });

test("atalho Ctrl+Shift+D, sem Alt/AltGr, sem Cmd e sem repetição", () => {
  assert.ok(isDictationShortcut(k("D", { ctrlKey: true, shiftKey: true })));
  assert.ok(isDictationShortcut(k("d", { ctrlKey: true, shiftKey: true })));
  assert.ok(!isDictationShortcut(k("d", { ctrlKey: true })));
  assert.ok(!isDictationShortcut(k("d", { shiftKey: true })));
  assert.ok(!isDictationShortcut(k("d", { ctrlKey: true, shiftKey: true, altKey: true })));
  assert.ok(!isDictationShortcut(k("d", { ctrlKey: true, shiftKey: true, repeat: true })));
  assert.ok(!isDictationShortcut(k("D", { ctrlKey: true, shiftKey: true, metaKey: true })));
  assert.ok(!isDictationShortcut(k("e", { ctrlKey: true, shiftKey: true })));
});

test("duas ativações seguidas: a segunda é ignorada até passar o intervalo", () => {
  const last = { at: 0 };
  assert.equal(tooSoon(last, 5000), false);
  assert.equal(tooSoon(last, 5000 + DICTATION_GAP_MS - 1), true);
  assert.equal(tooSoon(last, 5000 + DICTATION_GAP_MS), false);
});
