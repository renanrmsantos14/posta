// Ordem da lista de mensagens: Data (padrão), Remetente, Assunto e Tamanho, crescente ou decrescente.
// O valor guardado em `settings["list:sort"]` e enviado ao backend tem o formato `chave:direção` (ex.: `sender:asc`).
// O padrão (data, mais recente primeiro) não envia nada: o backend segue o caminho de sempre.
import type { MessageSummary } from "./api";

export type SortKey = "date" | "sender" | "subject" | "size";
export interface SortSpec { key: SortKey; desc: boolean }

export const SORT_SETTING = "list:sort";
export const DEFAULT_SORT: SortSpec = { key: "date", desc: true };
export const SORT_KEYS: SortKey[] = ["date", "sender", "subject", "size"];
export const SORT_LABEL: Record<SortKey, string> = { date: "Data", sender: "Remetente", subject: "Assunto", size: "Tamanho" };
/** Rótulo da direção por chave: o que "crescente" e "decrescente" significam em cada uma. */
export const DIR_LABEL: Record<SortKey, [asc: string, desc: string]> = {
  date: ["Mais antigas primeiro", "Mais recentes primeiro"],
  sender: ["A → Z", "Z → A"],
  subject: ["A → Z", "Z → A"],
  size: ["Menores primeiro", "Maiores primeiro"],
};

export const encodeSort = (s: SortSpec) => `${s.key}:${s.desc ? "desc" : "asc"}`;
export const isDefaultSort = (s: SortSpec) => s.key === "date" && s.desc;
/** Parâmetro para o backend: ausente no padrão. */
export const sortParam = (s: SortSpec) => (isDefaultSort(s) ? undefined : encodeSort(s));

export function parseSort(v: string | undefined | null): SortSpec {
  const [k, d] = (v ?? "").split(":");
  const key = SORT_KEYS.find((x) => x === k);
  return key ? { key, desc: d !== "asc" } : DEFAULT_SORT;
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const PREFIX = /^(re|res|fwd|fw|enc|aw|tr|rv):\s*/;
/** Assunto sem "Re:"/"Enc:"... repetidos, minúsculas, sem acento: a chave da ordem por assunto (espelha `threads::normalize_subject`). */
export function subjectKey(subject: string): string {
  let t = fold(subject.trim());
  while (PREFIX.test(t)) t = t.replace(PREFIX, "");
  return t.split(/\s+/).filter(Boolean).join(" ");
}
/** Chave do remetente: o nome, ou o endereço quando não há nome. */
export const senderKey = (m: Pick<MessageSummary, "from_name" | "from_addr">) => fold(m.from_name || m.from_addr);

/** Chave de ordem de uma linha: número (data, tamanho) ou texto (remetente, assunto). */
type KeyRow = Pick<MessageSummary, "from_name" | "from_addr" | "subject" | "date" | "size">;
export function sortKeyOf(m: KeyRow, key: SortKey, topDate = m.date): number | string {
  return key === "date" ? topDate : key === "size" ? m.size ?? 0 : key === "sender" ? senderKey(m) : subjectKey(m.subject);
}

/** Comparador da ordem da lista: fixadas primeiro, depois a chave e o id no sentido pedido. Só o mock e os testes o usam. */
export function compareBy(s: SortSpec, topDate: (m: MessageSummary) => number = (m) => m.date) {
  return (a: MessageSummary, b: MessageSummary): number => {
    if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
    const ka = sortKeyOf(a, s.key, topDate(a));
    const kb = sortKeyOf(b, s.key, topDate(b));
    const c = ka < kb ? -1 : ka > kb ? 1 : a.id - b.id;
    return s.desc ? -c : c;
  };
}
