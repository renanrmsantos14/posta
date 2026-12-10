// Motor de tradução: um Web Worker com o bergamot-translator (WASM). Criado só no primeiro "Traduzir" e
// encerrado depois de alguns minutos sem uso, para devolver a memória dos modelos.
import { readModel } from "./packs";

const IDLE_MS = 5 * 60_000;
interface Call { ok: (v: unknown) => void; ko: (e: Error) => void }

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let seq = 0;
const calls = new Map<number, Call>();
const loaded = new Map<string, Promise<void>>();
let idle: ReturnType<typeof setTimeout> | undefined;

function call<T>(name: string, args: unknown[], transfer: Transferable[] = []): Promise<T> {
  return new Promise<T>((ok, ko) => {
    // O worker pode ter parado (erro ou inatividade) entre um passo e outro da mesma tradução.
    if (!worker) return ko(new Error("O tradutor parou"));
    const id = ++seq;
    calls.set(id, { ok: ok as (v: unknown) => void, ko });
    worker.postMessage({ id, name, args }, transfer);
  });
}

function stop(reason: string) {
  worker?.terminate();
  worker = null;
  ready = null;
  loaded.clear();
  for (const c of calls.values()) c.ko(new Error(reason));
  calls.clear();
}

function start() {
  if (ready) return ready;
  // Arquivos copiados de @browsermt/bergamot-translator pelo plugin do vite.config.ts (fora do pacote inicial).
  worker = new Worker("/bergamot/posta-worker.js");
  worker.onmessage = ({ data }: MessageEvent<{ id: number; result?: unknown; error?: { message?: string } }>) => {
    const c = calls.get(data.id);
    if (!c) return;
    calls.delete(data.id);
    if (data.error) c.ko(new Error(data.error.message || "Falha no tradutor"));
    else c.ok(data.result);
  };
  worker.onerror = (e) => stop(e.message || "O tradutor parou");
  ready = call<void>("initialize", [{ cacheSize: 0 }]).catch((e) => { stop(String(e)); throw e; });
  return ready;
}

function touch() {
  clearTimeout(idle);
  idle = setTimeout(() => { if (!calls.size) stop("Tradutor encerrado por inatividade"); }, IDLE_MS);
}

async function ensure(id: string) {
  let p = loaded.get(id);
  if (!p) {
    p = readModel(id).then((b) => {
      const [from, to] = id.split("-");
      return call<void>("loadTranslationModel", [{ from, to }, b], [b.model, b.shortlist, ...b.vocabs]);
    });
    p.catch(() => loaded.delete(id));
    loaded.set(id, p);
  }
  return p;
}

export class Cancelled extends Error {
  constructor() { super("Tradução cancelada"); this.name = "Cancelled"; }
}

/**
 * Traduz os textos (HTML em linha) pela rota de modelos (ex.: ["es-en", "en-pt"]). Os lotes vão um por vez;
 * entre um e outro, `signal` cancelado interrompe e `onProgress` informa a fração pronta.
 */
export async function translate(models: string[], texts: string[][], signal: AbortSignal, onProgress: (frac: number) => void) {
  touch();
  await start();
  for (const m of models) await ensure(m);
  const pairs = models.map((m) => { const [from, to] = m.split("-"); return { from, to }; });
  const total = texts.reduce((s, b) => s + b.length, 0) || 1;
  const out: string[][] = [];
  let done = 0;
  for (const batch of texts) {
    if (signal.aborted) throw new Cancelled();
    const res = await call<{ target: { text: string } }[]>("translate", [{ models: pairs, texts: batch.map((text) => ({ text, html: true })) }]);
    out.push(res.map((r) => r.target.text));
    done += batch.length;
    onProgress(done / total);
    touch();
  }
  if (signal.aborted) throw new Cancelled();
  return out;
}
