// Triagem em cartões: a pilha (o que falta, o que já foi feito, o que foi pulado), o gesto e as teclas.
// Puro (sem React nem DOM) para rodar nos testes do Node; o componente CardTriage só desenha e chama as ações.

export type TriageMove = "archive" | "snooze" | "reply" | "skip";
export type TriageDir = "left" | "right" | "up" | "down";

/** Esquerda arquiva, direita adia, cima abre a resposta rápida, baixo pula. */
export const MOVE_OF: Record<TriageDir, TriageMove> = { left: "archive", right: "snooze", up: "reply", down: "skip" };
export const DIR_OF: Record<TriageMove, TriageDir> = { archive: "left", snooze: "right", reply: "up", skip: "down" };

export interface Deck<T> {
  /** O primeiro é o cartão da vez. */
  queue: T[];
  /** Cartões já tratados, do mais antigo ao mais novo; o último é o que "Desfazer" devolve. */
  done: { item: T; move: TriageMove }[];
  /** Total do começo (ou da última volta pelas puladas): base do progresso. */
  total: number;
}

export const deckOf = <T>(items: T[]): Deck<T> => ({ queue: items, done: [], total: items.length });

/** Tira o cartão da vez com o gesto `move`. Pilha vazia: nada muda. */
export function settle<T>(d: Deck<T>, move: TriageMove): Deck<T> {
  const [head, ...rest] = d.queue;
  if (head === undefined) return d;
  return { ...d, queue: rest, done: [...d.done, { item: head, move }] };
}

/** Devolve o último cartão tratado ao topo; `last` diz qual foi o gesto (para desfazer a ação certa). */
export function unsettle<T>(d: Deck<T>): { deck: Deck<T>; last: { item: T; move: TriageMove } | null } {
  const last = d.done.at(-1) ?? null;
  if (!last) return { deck: d, last: null };
  return { deck: { ...d, queue: [last.item, ...d.queue], done: d.done.slice(0, -1) }, last };
}

/** O servidor recusou o gesto já feito: o cartão sai de `done` e volta ao topo (o progresso recua).
 *  Se não estiver em `done` (já desfeito, ou de uma volta anterior), nada muda. */
export function reopen<T>(d: Deck<T>, match: (item: T) => boolean): Deck<T> {
  const i = d.done.findIndex((x) => match(x.item));
  if (i < 0) return d;
  return { ...d, queue: [d.done[i].item, ...d.queue], done: [...d.done.slice(0, i), ...d.done.slice(i + 1)] };
}

/** Puladas desta volta, na ordem em que apareceram. */
export const skipped = <T>(d: Deck<T>): T[] => d.done.filter((x) => x.move === "skip").map((x) => x.item);

/** Nova volta só com as puladas; o que já foi arquivado/adiado/respondido não volta. */
export function revisit<T>(d: Deck<T>): Deck<T> {
  return deckOf(skipped(d));
}

/** Itens tratados (0..total) e fração para a barra de progresso. */
export function progress<T>(d: Deck<T>): { left: number; handled: number; ratio: number } {
  const left = d.queue.length;
  const handled = Math.max(0, d.total - left);
  return { left, handled, ratio: d.total ? handled / d.total : 1 };
}

/** Distância (px) que dispara o gesto ao soltar; abaixo disso o cartão volta ao lugar. */
export const FLING_PX = 110;
/** Velocidade (px/ms) que dispara mesmo com pouca distância (o "peteleco"). */
export const FLING_SPEED = 0.6;

/** Direção dominante do arrasto, ou null se ainda está perto do centro (`min` px). */
export function dirOf(dx: number, dy: number, min = 0): TriageDir | null {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (Math.max(ax, ay) <= min) return null;
  return ax >= ay ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up");
}

/** Ao soltar: o gesto vale se passou de FLING_PX ou se foi rápido o bastante na direção dominante. */
export function releaseDir(dx: number, dy: number, vx = 0, vy = 0): TriageDir | null {
  const dir = dirOf(dx, dy);
  if (!dir) return null;
  const dist = dir === "left" || dir === "right" ? Math.abs(dx) : Math.abs(dy);
  const speed = dir === "left" || dir === "right" ? Math.abs(vx) : Math.abs(vy);
  return dist >= FLING_PX || (dist >= 24 && speed >= FLING_SPEED) ? dir : null;
}

/** Quanto (0..1) o arrasto já avançou rumo a disparar: acende o rótulo da ação. */
export const pull = (dx: number, dy: number) => Math.min(1, Math.max(Math.abs(dx), Math.abs(dy)) / FLING_PX);

export type TriageKey = TriageMove | "undo" | "close" | "send";

/** Teclas da triagem: setas e as letras de sempre (e arquiva, r responde, j pula, h/l adia), z/Ctrl+Z desfaz, Esc fecha.
 *  `typing`: o foco está na resposta rápida (só Esc e Ctrl+Enter valem). */
export function triageKey(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }, typing: boolean): TriageKey | null {
  if (e.altKey) return null;
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === "Escape") return "close";
  if (typing) return mod && e.key === "Enter" ? "send" : null;
  if (mod) return e.key.toLowerCase() === "z" && !e.shiftKey ? "undo" : null;
  if (e.shiftKey) return null;
  switch (e.key) {
    case "ArrowLeft": return "archive";
    case "ArrowRight": return "snooze";
    case "ArrowUp": return "reply";
    case "ArrowDown": return "skip";
  }
  switch (e.key.toLowerCase()) {
    case "e": return "archive";
    case "l": case "h": return "snooze";
    case "r": return "reply";
    case "j": case " ": return "skip";
    case "z": case "backspace": return "undo";
  }
  return null;
}
