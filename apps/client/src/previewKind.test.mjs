// Rodar: pnpm --filter client test
import test from "node:test";
import assert from "node:assert/strict";
import { blobType, decodeText, position, previewKind, TEXT_MAX } from "./previewKind.ts";

test("tipos com visualização", () => {
  assert.equal(previewKind("foto.jpg", "image/jpeg"), "image");
  assert.equal(previewKind("planta.pdf", "application/pdf"), "pdf");
  assert.equal(previewKind("dados.csv", "text/csv"), "text");
  assert.equal(previewKind("resp.json", "application/json"), "text");
  assert.equal(previewKind("voz.m4a", "audio/mp4"), "audio");
  assert.equal(previewKind("clipe.mp4", "video/mp4"), "video");
});
test("octet-stream cai para a extensão", () => {
  assert.equal(previewKind("scan.PDF", "application/octet-stream"), "pdf");
  assert.equal(previewKind("a.png", "application/octet-stream"), "image");
  assert.equal(previewKind("saida.log", "application/octet-stream"), "text");
});
test("Office e desconhecidos não têm visualização", () => {
  assert.equal(previewKind("contrato.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"), "none");
  assert.equal(previewKind("orçamento.xlsx", "application/vnd.ms-excel"), "none");
  assert.equal(previewKind("sem-extensao", "application/octet-stream"), "none");
});
test("HTML nunca vira text/html; SVG vira imagem sem script", () => {
  assert.equal(previewKind("evil.html", "text/html"), "text");
  assert.equal(blobType("text", "evil.html", "text/html"), "text/plain");
  assert.equal(previewKind("logo.svg", "image/svg+xml"), "image");
  assert.equal(blobType("image", "logo.svg", "image/svg+xml"), "image/svg+xml");
  assert.equal(blobType("image", "x.jpg", "application/octet-stream"), "image/jpeg");
});
test("texto: corta o excesso e tira o BOM", () => {
  const big = new Uint8Array(TEXT_MAX + 10).fill(97);
  const r = decodeText(big);
  assert.equal(r.truncated, true);
  assert.equal(r.text.length, TEXT_MAX);
  assert.equal(decodeText(new TextEncoder().encode("﻿oi")).text, "oi");
});
test("posição", () => assert.equal(position(1, 3), "2 de 3"));
