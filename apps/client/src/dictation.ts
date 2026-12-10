// Ditado do sistema no Composer: o botão "Ditar" liga o ditado do próprio sistema operacional, sem gravar nem enviar áudio.
// Windows: o app injeta Win+H (comando Tauri `start_dictation`, src-tauri/src/dictation.rs). Android: o botão foca o corpo e
// abre o teclado; o ditado é o microfone do teclado. Linux e navegador: sem botão. Este arquivo não importa nada de React
// nem de Tauri no topo, para o teste rodar no Node.

export type DictationPlatform = "windows" | "android";

/** Plataforma com ditado, ou null (Linux, macOS, navegador). `forced` só vale fora do Tauri (modo de exemplo, para prints). */
export function dictationPlatform(ua: string, tauri: boolean, forced?: string | null): DictationPlatform | null {
  if (!tauri) return forced === "windows" || forced === "android" ? forced : null;
  if (/Android/i.test(ua)) return "android";
  if (/Windows/i.test(ua)) return "windows";
  return null;
}

/** `?dictar=windows|android` na URL do `pnpm dev`: simula a plataforma no modo de exemplo. Nunca existe no build de produção. */
export function forcedPlatform(): string | null {
  if (!(import.meta as { env?: { DEV?: boolean } }).env?.DEV) return null;
  try { return new URLSearchParams(location.search).get("dictar"); } catch { return null; }
}

/** Atalho livre no app: Ctrl+Shift+D (sem Alt, que no AltGr do teclado ABNT vira Ctrl+Alt; sem repetição de tecla segurada). */
export function isDictationShortcut(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "repeat">): boolean {
  return e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && !e.repeat && e.key.toLowerCase() === "d";
}

export const DICTATION_TIP = {
  windows: "Ditar (ditado do Windows, Win+H). Se não abrir: Configurações › Acessibilidade › Teclado, e confira o idioma de fala.",
  android: "Ditar (microfone do teclado)",
} as const;

export const DICTATION_KEY = "Ctrl+Shift+D";

/** Intervalo mínimo entre duas ativações. Win+H alterna a barra: dois toques seguidos abririam e fechariam. */
export const DICTATION_GAP_MS = 900;

/** `true` se esta ativação deve ser ignorada (cedo demais depois da última); senão registra `now`. */
export function tooSoon(last: { at: number }, now: number): boolean {
  if (last.at && now - last.at < DICTATION_GAP_MS) return true;
  last.at = now;
  return false;
}

/** Guarda a posição do cursor/seleção dentro do corpo, para voltar a ela depois que o foco passar por outro campo. */
export function trackBodySelection(body: HTMLElement, saved: { range: Range | null }): () => void {
  const on = () => {
    const sel = document.getSelection();
    if (sel && sel.rangeCount && body.contains(sel.anchorNode) && body.contains(sel.focusNode)) saved.range = sel.getRangeAt(0).cloneRange();
  };
  document.addEventListener("selectionchange", on);
  return () => document.removeEventListener("selectionchange", on);
}

/** Põe o foco no corpo, na posição em que o cursor estava (seleção ativa continua selecionada: o ditado a substitui). Sem posição, no fim do texto. */
export function focusBody(body: HTMLElement, saved: { range: Range | null }) {
  const sel = document.getSelection();
  const inside = !!sel && sel.rangeCount > 0 && body.contains(sel.anchorNode) && body.contains(sel.focusNode);
  if (document.activeElement !== body) body.focus({ preventScroll: true });
  if (document.activeElement === body && inside) return;
  const r = saved.range && body.contains(saved.range.startContainer) && body.contains(saved.range.endContainer) ? saved.range : null;
  const range = r ?? (() => { const e = document.createRange(); e.selectNodeContents(body); e.collapse(false); return e; })();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/** Espera o foco assentar no WebView antes de o Windows ler o campo ativo (dois quadros + uma folga). */
const settle = () => new Promise<void>((ok) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(ok, 60))));

/**
 * Foca o corpo e liga o ditado. Retorna "simulated" no modo de exemplo; lança Error com texto para o usuário se o sistema recusar.
 * Android: só foca (o teclado abre sozinho; o microfone é do teclado).
 */
export async function dictate(body: HTMLElement, saved: { range: Range | null }, platform: DictationPlatform, tauri: boolean): Promise<"started" | "simulated"> {
  focusBody(body, saved);
  if (platform === "android") return "started";
  await settle();
  if (!tauri) return "simulated";
  const { invoke } = await import("@tauri-apps/api/core");
  try { await invoke("start_dictation"); } catch (e) { throw new Error(typeof e === "string" ? e : "Não consegui abrir o ditado. Aperte Win+H."); }
  return "started";
}
