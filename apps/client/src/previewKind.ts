// Que tipo de pré-visualização cada anexo ganha. Função pura (sem DOM), testada em previewKind.test.mjs.
export type PreviewKind = "image" | "pdf" | "text" | "audio" | "video" | "none";

/** Acima disso o anexo não é carregado na visualização: só oferece Salvar. */
export const PREVIEW_MAX = 25 * 1024 * 1024;
/** Texto grande demais para o <pre>: mostra o começo e avisa. */
export const TEXT_MAX = 512 * 1024;

const IMAGE = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "ico", "svg"]);
const TEXT = new Set(["txt", "csv", "tsv", "json", "log", "md", "xml", "yml", "yaml", "ini", "html", "htm"]);
const AUDIO = new Set(["mp3", "wav", "ogg", "oga", "m4a", "aac", "flac", "opus"]);
const VIDEO = new Set(["mp4", "webm", "m4v", "mov", "ogv"]);

const ext = (name: string) => (name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "");

/** O tipo declarado manda; octet-stream ou tipo estranho cai para a extensão. */
export function previewKind(name: string, mime: string): PreviewKind {
  const m = mime.toLowerCase().split(";")[0].trim();
  const e = ext(name);
  if (m === "application/pdf" || e === "pdf") return "pdf";
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("audio/")) return "audio";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("text/") || ["application/json", "application/xml", "application/x-yaml"].includes(m)) return "text";
  if (IMAGE.has(e)) return "image";
  if (AUDIO.has(e)) return "audio";
  if (VIDEO.has(e)) return "video";
  if (TEXT.has(e)) return "text";
  return "none";
}

/**
 * Tipo para o blob: imagens vão por <img> (SVG não executa script ali), e HTML nunca vai como
 * text/html — só como texto, dentro de <pre>.
 */
export function blobType(kind: PreviewKind, name: string, mime: string): string {
  const e = ext(name);
  if (kind === "image") {
    if (e === "svg" || mime.toLowerCase().includes("svg")) return "image/svg+xml";
    return mime.toLowerCase().startsWith("image/") ? mime : `image/${e === "jpg" ? "jpeg" : e}`;
  }
  if (kind === "pdf") return "application/pdf";
  if (kind === "audio" || kind === "video") return mime.toLowerCase().startsWith(`${kind}/`) ? mime : `${kind}/${e}`;
  return "text/plain";
}

/** Texto do anexo para o <pre>: UTF-8, sem BOM, cortado em TEXT_MAX. */
export function decodeText(bytes: Uint8Array): { text: string; truncated: boolean } {
  const truncated = bytes.length > TEXT_MAX;
  const text = new TextDecoder("utf-8").decode(truncated ? bytes.subarray(0, TEXT_MAX) : bytes);
  return { text: text.replace(/^﻿/, ""), truncated };
}

/** "2 de 3" para o cabeçalho. */
export const position = (index: number, total: number) => `${index + 1} de ${total}`;
