// Pacotes de idioma do tradutor (modelos do Firefox Translations, projeto Bergamot, licença MPL-2.0).
// Baixados uma vez, só com o consentimento do usuário, conferidos por SHA-256 e guardados no IndexedDB do WebView,
// que fica dentro da pasta de dados do app. Depois disso a tradução não usa a rede.

import { isTauri } from "../api";
import { MODELS, MODELS_BASE, modelSize, route, type Kind, type PackFile } from "./route";

// ---------- IndexedDB ----------
const DB = "posta-translate";
let dbp: Promise<IDBDatabase> | undefined;
function db() {
  return (dbp ??= new Promise<IDBDatabase>((ok, ko) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("files");
      req.result.createObjectStore("packs");
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => { dbp = undefined; ko(req.error); };
  }));
}
function tx<T>(stores: string[], mode: IDBTransactionMode, run: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  return db().then((d) => new Promise<T>((ok, ko) => {
    const t = d.transaction(stores, mode);
    const req = run(t);
    t.oncomplete = () => ok(req ? req.result : (undefined as T));
    t.onerror = () => ko(t.error);
    t.onabort = () => ko(t.error ?? new Error("Gravação cancelada"));
  }));
}

export interface Installed { id: string; size: number; at: number }

/** Modelos instalados por completo (os três arquivos conferidos). */
export const installed = () => tx<Installed[]>(["packs"], "readonly", (t) => t.objectStore("packs").getAll());

export async function missing(from: string) {
  const have = new Set((await installed()).map((p) => p.id));
  return route(from).filter((id) => !have.has(id));
}

export async function removePack(id: string) {
  await tx(["files", "packs"], "readwrite", (t) => {
    t.objectStore("packs").delete(id);
    for (const k of ["model", "lex", "vocab"]) t.objectStore("files").delete(`${id}/${k}`);
  });
  packsChanged();
}

const subs = new Set<() => void>();
export const onPacksChanged = (fn: () => void) => (subs.add(fn), () => void subs.delete(fn));
const packsChanged = () => subs.forEach((fn) => fn());

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

let job = 0;

/**
 * Bytes do arquivo. No app, o download passa pelo Rust (`translate_download`): o bucket só libera CORS para
 * http://localhost, então o `fetch` do WebView seria bloqueado. No navegador (`pnpm dev`), `fetch` direto.
 */
async function getBytes(file: PackFile, signal: AbortSignal, onBytes: (n: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  if (isTauri) {
    const { Channel, invoke } = await import("@tauri-apps/api/core");
    const id = ++job;
    let seen = 0;
    const progress = new Channel<number>((n) => { onBytes(n - seen); seen = n; });
    const cancel = () => void invoke("translate_cancel", { job: id });
    signal.addEventListener("abort", cancel, { once: true });
    try {
      return new Uint8Array(await invoke<ArrayBuffer>("translate_download", { job: id, path: file.path, size: file.size, progress }));
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }
  const res = await fetch(MODELS_BASE + file.path, { signal, cache: "no-store" });
  if (!res.ok || !res.body) throw new Error(`Servidor respondeu ${res.status}`);
  const buf = new Uint8Array(file.size);
  let at = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > file.size) throw new Error("Arquivo maior que o esperado (corrompido)");
    buf.set(value, at);
    at += value.length;
    onBytes(value.length);
  }
  return buf.subarray(0, at);
}

/** Baixa um arquivo com progresso; confere tamanho e SHA-256 antes de devolver. */
async function fetchFile(file: PackFile, signal: AbortSignal, onBytes: (n: number) => void) {
  const buf = await getBytes(file, signal, onBytes);
  if (buf.byteLength !== file.size) throw new Error("Download incompleto");
  if (hex(await crypto.subtle.digest("SHA-256", buf)) !== file.sha256) throw new Error("Arquivo corrompido (verificação de integridade falhou)");
  return buf.buffer; // tamanho conferido: o Uint8Array cobre o buffer inteiro
}

/** Baixa os modelos que faltam. `onProgress` recebe bytes baixados e total. Cancelar ou falhar não deixa pacote pela metade. */
export async function download(ids: string[], onProgress: (done: number, total: number) => void, signal: AbortSignal) {
  const total = ids.reduce((s, id) => s + modelSize(id), 0);
  let done = 0;
  onProgress(0, total);
  for (const id of ids) {
    const bufs: [Kind, ArrayBuffer][] = [];
    for (const file of MODELS[id].files) {
      bufs.push([file.kind, await fetchFile(file, signal, (n) => onProgress((done += n), total))]);
    }
    // Arquivos e registro do pacote na mesma transação: ou o pacote está inteiro, ou não está.
    await tx(["files", "packs"], "readwrite", (t) => {
      for (const [k, b] of bufs) t.objectStore("files").put(b, `${id}/${k}`);
      t.objectStore("packs").put({ id, size: modelSize(id), at: Date.now() } satisfies Installed, id);
    });
    packsChanged();
  }
}

async function gunzip(buf: ArrayBuffer) {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

/** Arquivos de um modelo instalado, já descompactados, prontos para o motor. */
export async function readModel(id: string) {
  const get = (k: Kind) => tx<ArrayBuffer | undefined>(["files"], "readonly", (t) => t.objectStore("files").get(`${id}/${k}`));
  const [model, lex, vocab] = await Promise.all([get("model"), get("lex"), get("vocab")]);
  if (!model || !lex || !vocab) throw new Error("Pacote de idioma incompleto: baixe de novo");
  const [m, l, v] = await Promise.all([gunzip(model), gunzip(lex), gunzip(vocab)]);
  return { model: m, shortlist: l, vocabs: [v] };
}
