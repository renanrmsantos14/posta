// Parte carregada sob demanda (primeiro "Traduzir"): divide o corpo, manda ao motor e remonta.
import { translate } from "./engine";
import { apply, applyText, batches, segments, textSegments } from "./segment";

export { Cancelled } from "./engine";
export { download, missing } from "./packs";
export { modelSize } from "./route";

export interface Source { id: number; body_html: string; body_text: string }
export interface Result { html?: string; text?: string }

export async function run(m: Source, models: string[], signal: AbortSignal, onFrac: (f: number) => void): Promise<Result> {
  if (m.body_html) {
    const doc = new DOMParser().parseFromString(m.body_html, "text/html");
    const segs = segments(doc.body);
    const out = await translate(models, batches(segs).map((g) => g.map((s) => s.html)), signal, onFrac);
    apply(doc, segs, out.flat());
    return { html: "<!doctype html>" + doc.documentElement.outerHTML };
  }
  const parts = textSegments(m.body_text);
  const out = await translate(models, batches(parts.segs).map((g) => g.map((s) => s.html)), signal, onFrac);
  return { text: applyText(parts, out.flat()) };
}
