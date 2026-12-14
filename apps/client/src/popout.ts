// Janelas separadas (só desktop): a mensagem ou a escrita numa janela própria, com a mesma SPA.
// A janela nova abre `index.html?janela=mensagem&id=N` ou `?janela=escrita&rascunho=<id>`; o App lê `janela` e,
// fora da principal, não sincroniza, não notifica nem ouve a bandeja (quem faz isso é a principal).
// Mudanças feitas numa janela (lida, excluir, mover, rascunho) avisam as outras pelo evento `janela-mudou`;
// o envio vai para a principal (`janela-enviar`), que mostra o "Desfazer" e manda, e a janela secundária fecha na hora.
// No navegador (`pnpm dev`, sem Tauri) cai para `window.open` e BroadcastChannel, para dar para ver as telas no mock.
import { api, isTauri } from "./api";
import type { ComposeInit } from "./Composer";
import "./popout.css";

export type Janela =
  | { kind: "main" }
  | { kind: "mensagem"; id: number }
  | { kind: "escrita"; draft: string };

function parse(search: string): Janela {
  const q = new URLSearchParams(search);
  const id = Number(q.get("id"));
  if (q.get("janela") === "mensagem" && Number.isInteger(id) && id > 0) return { kind: "mensagem", id };
  const draft = q.get("rascunho");
  if (q.get("janela") === "escrita" && draft) return { kind: "escrita", draft };
  return { kind: "main" };
}

/** Papel desta janela, lido uma vez da URL; vai também para `html[data-janela]` (popout.css). */
export const janela: Janela = parse(location.search);
if (janela.kind !== "main") document.documentElement.dataset.janela = janela.kind;
/** Janela secundária: sem sync, IDLE, notificações nem bandeja. */
export const solo = janela.kind !== "main";
/** No Android não há janelas: a opção some. No navegador vale o fallback com `window.open`. */
export const canPopout = !/Android/i.test(navigator.userAgent);

const CHANGED = "janela-mudou";
const SEND = "janela-enviar";
const STASH = "posta.janela:";
/** Identifica esta janela nos avisos, para não reagir ao próprio. */
const self = `${janela.kind}-${Math.random().toString(36).slice(2, 8)}`;
const channel = !isTauri && "BroadcastChannel" in window ? new BroadcastChannel("renanmail-janelas") : null;

function emitAll(name: string, payload: unknown) {
  if (channel) return channel.postMessage({ name, payload });
  if (isTauri) void import("@tauri-apps/api/event").then(({ emit }) => emit(name, payload)).catch(() => {});
}

function listenAll<T>(name: string, run: (p: T) => void): () => void {
  if (channel) {
    const on = (e: MessageEvent) => { if (e.data?.name === name) run(e.data.payload as T); };
    channel.addEventListener("message", on);
    return () => channel.removeEventListener("message", on);
  }
  if (!isTauri) return () => {};
  let off: (() => void) | undefined;
  let alive = true;
  void import("@tauri-apps/api/event")
    .then(({ listen }) => listen<T>(name, (e) => run(e.payload)))
    .then((un) => (alive ? (off = un) : un()))
    .catch(() => {});
  return () => { alive = false; off?.(); };
}

// Operações do núcleo que mudam o que as outras janelas mostram: depois de cada uma, avisa (agrupado em 300 ms).
const MUTATING = [
  "snooze", "unsnooze", "setPinned", "scheduleSend", "createFolder", "renameFolder", "deleteFolder", "moveToFolder",
  "copyMany", "copyToFolder", "setCategory", "updateAccount", "move", "moveMany", "deleteForever", "deleteForeverMany",
  "setSeen", "setFlagged", "removeAccount", "saveDraft", "deleteDraft", "send",
] as const;
let pending: ReturnType<typeof setTimeout> | undefined;
const announce = () => {
  clearTimeout(pending);
  pending = setTimeout(() => emitAll(CHANGED, self), 300);
};
const table = api as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
for (const name of MUTATING) {
  const fn = table[name];
  if (typeof fn !== "function") continue;
  table[name] = (...a: unknown[]) => fn(...a).then((r) => { announce(); return r; });
}

/** Outra janela mudou algo; com `mail`, também quando o núcleo avisa mudança na caixa. Devolve o desligar. */
export function onOtherWindowChanged(run: () => void, mail = false): () => void {
  const offs = [listenAll<string>(CHANGED, (from) => from !== self && run())];
  if (mail && isTauri) offs.push(listenAll("mail-delta", run), listenAll("mail-changed", run));
  return () => offs.forEach((f) => f());
}

/** Abre a mensagem numa janela própria; se ela já está aberta, só traz para a frente. */
export async function openMessageWindow(id: number, title: string) {
  if (!isTauri) return void window.open(`${location.pathname}?janela=mensagem&id=${id}`, `msg-${id}`, "popup,width=900,height=760");
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("open_message_window", { id, title: title || "Mensagem" });
}

/** Leva a escrita para uma janela própria. O texto já foi gravado como rascunho (o id vai na URL);
 * o que o rascunho não guarda (anexos, remetente, título) segue num pacote que a janela nova busca uma vez. */
export async function popOutCompose(d: ComposeInit & { draftId: string }) {
  const handoff = { ...d, restored: true };
  if (!isTauri) {
    try { localStorage.setItem(STASH + d.draftId, JSON.stringify(handoff)); } catch { /* sem armazenamento: abre só com o rascunho */ }
    return void window.open(`${location.pathname}?janela=escrita&rascunho=${encodeURIComponent(d.draftId)}`, `escrita-${d.draftId}`, "popup,width=820,height=760");
  }
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("open_compose_window", { draft: d.draftId, title: d.title, handoff });
}

/** Janela de escrita: monta o Composer a partir do rascunho salvo mais o pacote da janela de origem. */
export async function takeComposeInit(draftId: string): Promise<ComposeInit | null> {
  let extra: Partial<ComposeInit> | null = null;
  if (isTauri) {
    const { invoke } = await import("@tauri-apps/api/core");
    extra = await invoke<Partial<ComposeInit> | null>("take_compose_handoff", { draft: draftId }).catch(() => null);
  } else {
    try {
      const raw = localStorage.getItem(STASH + draftId);
      localStorage.removeItem(STASH + draftId);
      extra = raw ? JSON.parse(raw) : null;
    } catch { /* pacote ilegível: segue com o rascunho */ }
  }
  const stored = (await api.listDrafts().catch(() => [])).find((s) => s.id === draftId);
  if (!stored && !extra?.account) return null;
  return {
    title: "Nova mensagem", reply_to: null, to: "", subject: "", body: "",
    ...extra,
    ...(stored && { account: stored.account, reply_to: stored.reply_to, to: stored.to, cc: stored.cc, bcc: stored.bcc, subject: stored.subject, body: stored.body, html: stored.html || undefined }),
    account: stored?.account ?? extra!.account!,
    draftId,
    restored: true,
  };
}

/** Janela secundária: o envio fica com a principal (que tem o "Desfazer" e a Caixa de saída). */
export const handOffSend = (d: ComposeInit) => emitAll(SEND, d);
/** Principal: recebe os envios das janelas secundárias. */
export const onHandOffSend = (run: (d: ComposeInit) => void) => (solo ? () => {} : listenAll<ComposeInit>(SEND, run));

/** Fecha esta janela (secundária). */
export function closeSelf() {
  if (!isTauri) return window.close();
  void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().destroy()).catch(() => {});
}

/** Janela de escrita: o X da janela passa pelo mesmo fechar do Composer (Esc), que grava o rascunho antes de sair. */
export function interceptClose(run: () => void): () => void {
  if (!isTauri) return () => {};
  let off: (() => void) | undefined;
  let alive = true;
  void import("@tauri-apps/api/window")
    .then(({ getCurrentWindow }) => getCurrentWindow().onCloseRequested((e) => { e.preventDefault(); run(); }))
    .then((un) => (alive ? (off = un) : un()))
    .catch(() => {});
  return () => { alive = false; off?.(); };
}

/** Título da janela secundária (assunto da mensagem ou da escrita). */
export function setWindowTitle(title: string) {
  document.title = title;
  if (isTauri) void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().setTitle(title)).catch(() => {});
}
