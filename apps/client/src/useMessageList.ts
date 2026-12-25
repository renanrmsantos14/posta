// Camada de dados da lista: é o único lugar que sabe como a lista chega.
// Pastas reais (Role) usam paginação por cursor (`list_messages_page`) e o evento `mail-delta` (inserir/atualizar/remover por id);
// as virtuais (estrela, todas as caixas, pastas do usuário, categorias) seguem por janela de offset e recarga.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type MailDelta, type MessageSummary, type View } from "./api";
import { DEFAULT_SORT, encodeSort, isDefaultSort, sortParam, type SortSpec } from "./listSort";
import { roleOf } from "./views";

export const PAGE = 100;
/** Páginas seguintes (rolagem): maiores, para a lista não parar para buscar a cada tela rolada. */
const PAGE_MORE = 300;

/** Primeira página de uma visão, já no formato que a lista guarda. */
export interface FirstPage { items: MessageSummary[]; next: string | null; more: boolean }

/** Busca a primeira página de `view` sem tocar em estado: quem chama decide quando ela entra na tela. */
export async function firstPage(view: View, count = PAGE, sort?: string): Promise<FirstPage> {
  const role = roleOf(view);
  if (role) {
    const pg = await api.listPage(role, null, count, sort);
    return { items: pg.items, next: pg.next, more: pg.next !== null };
  }
  const all = await api.list(view, count, 0, sort);
  return { items: all, next: null, more: all.length >= count };
}

const same = (a: MessageSummary, b: MessageSummary) =>
  a.id === b.id && a.seen === b.seen && a.flagged === b.flagged && a.pinned === b.pinned && a.category === b.category &&
  a.thread_count === b.thread_count && a.subject === b.subject && a.snippet === b.snippet && a.date === b.date && a.role === b.role;

/**
 * Aplica a lista nova sobre a atual reaproveitando os objetos que não mudaram.
 * Nada mudou: devolve a própria lista (React não re-renderiza); mudou pouco: só as linhas afetadas trocam de objeto.
 */
export function mergeList(prev: MessageSummary[], next: MessageSummary[]): MessageSummary[] {
  if (!prev.length) return next;
  const old = new Map(prev.map((m) => [m.id, m]));
  let identical = prev.length === next.length;
  const out = next.map((m, i) => {
    const o = old.get(m.id);
    const keep = o && same(o, m) ? o : m;
    if (identical && prev[i] !== keep) identical = false;
    return keep;
  });
  return identical ? prev : out;
}

/** Ordem da lista: fixadas primeiro, depois data e id, decrescentes. */
const before = (a: MessageSummary, b: MessageSummary) =>
  !!a.pinned !== !!b.pinned ? !!a.pinned : a.date !== b.date ? a.date > b.date : a.id > b.id;

/**
 * Aplica um delta sobre a lista carregada: tira o que saiu, troca o que mudou e insere o que chegou na posição certa.
 * `fresh` traz os resumos atuais dos ids pedidos (ausente = saiu da pasta); `asked` são os ids pedidos.
 * Uma chegada que cairia depois da última linha carregada fica de fora: a próxima página a traz.
 */
export function applyDeltaToList(prev: MessageSummary[], fresh: Map<number, MessageSummary>, asked: Set<number>, removed: Set<number>, moreBelow: boolean): MessageSummary[] {
  const next: MessageSummary[] = [];
  const placed = new Set<number>();
  /** Mudaram de posição (fixada ou data): saem e entram de novo no lugar certo. */
  const moved: MessageSummary[] = [];
  let touched = false;
  for (const m of prev) {
    if (removed.has(m.id) || (asked.has(m.id) && !fresh.has(m.id))) { touched = true; continue; }
    const f = fresh.get(m.id);
    if (!f) { next.push(m); continue; }
    placed.add(m.id);
    if (same(m, f)) { next.push(m); continue; }
    touched = true;
    if (!!f.pinned !== !!m.pinned || f.date !== m.date) moved.push(f); else next.push(f);
  }
  const arrivals = [...fresh.values()].filter((f) => !placed.has(f.id)).sort((a, b) => (before(a, b) ? -1 : 1));
  for (const m of [...moved, ...arrivals]) {
    let i = 0;
    while (i < next.length && !before(m, next[i])) i++;
    if (i === next.length && moreBelow) continue;
    next.splice(i, 0, m);
    touched = true;
  }
  return touched ? next : prev;
}

/**
 * `seed`: primeira página da pasta inicial, buscada antes de o React montar (a lista já nasce preenchida); só vale na ordem
 * padrão, porque a carga inicial a pede assim.
 * `sort`: ordem escolhida (Data, decrescente = padrão, mantém o caminho de sempre). Em qualquer outra, a lista vem na ordem
 * do backend e a chegada de mensagens (delta) recarrega o trecho carregado em vez de inserir por data.
 */
export function useMessageList(folder: View, pending: React.MutableRefObject<Set<number>>, afterLoad: () => void, seed?: FirstPage, sort: SortSpec = DEFAULT_SORT) {
  const sortRef = useRef(sort);
  sortRef.current = sort;
  const seedNow = isDefaultSort(sort) ? seed : undefined;
  const [messages, setMessages] = useState<MessageSummary[]>(() => seedNow?.items ?? []);
  const [results, setResults] = useState<MessageSummary[] | null>(null);
  /** Ordem em que a lista carregada foi pedida: cabeçalhos de data e coluna de tamanho seguem a lista, não a escolha, até a recarga chegar. */
  const [loadedSort, setLoadedSort] = useState(sort);
  const [hasMore, setHasMore] = useState(seedNow?.more ?? true);
  /** Ids que chegaram depois da primeira carga: entram com destaque. */
  const [freshIds, setFreshIds] = useState<Set<number>>(new Set());
  const known = useRef<Set<number> | null>(null);
  const folderRef = useRef(folder);
  folderRef.current = folder;
  const role = roleOf(folder);
  /** Cursor da próxima página (só pastas reais); null = acabou. */
  const cursor = useRef<string | null>(seedNow?.next ?? null);
  /** Sobe a cada recarga: uma página que voltou depois dela pertence à lista antiga e é descartada. */
  const gen = useRef(0);
  /** Sobe a cada delta aplicado: uma página que estava em voo durante um delta pode ter vindo com dados anteriores a ele. */
  const deltaSeq = useRef(0);
  const moreRef = useRef(seed?.more ?? true);
  /** A lista desta pasta já chegou? Enquanto não, lista vazia é espera e não "pasta vazia": a recarga atropelada por outra não entrega nada. */
  const [loaded, setLoaded] = useState(!!seed);
  const setMore = (v: boolean) => { moreRef.current = v; setHasMore(v); };

  const flash = (ids: number[]) => {
    if (!ids.length) return;
    setFreshIds(new Set(ids));
    setTimeout(() => setFreshIds(new Set()), 2000);
  };

  /** Recarrega as primeiras `count` linhas e aplica só a diferença. */
  const reload = useCallback(async (count = PAGE) => {
    const g = ++gen.current;
    const current = () => gen.current === g && folderRef.current === folder;
    // Vale também para a recarga que falhou: quem chamou avisa o erro, e a lista não fica em espera para sempre.
    const first = await firstPage(folder, Math.max(count, PAGE), sortParam(sortRef.current)).finally(() => { if (current()) setLoaded(true); });
    if (!current()) return;
    cursor.current = first.next;
    const list = first.items.filter((m) => !pending.current.has(m.id));
    if (known.current) {
      const seen = known.current;
      flash(list.filter((m) => !seen.has(m.id)).map((m) => m.id));
    }
    known.current = new Set(list.map((m) => m.id));
    setMessages((prev) => mergeList(prev, list));
    setLoadedSort((s) => (encodeSort(s) === encodeSort(sortRef.current) ? s : sortRef.current));
    setMore(first.more);
    afterLoad();
  }, [folder, pending, afterLoad]);

  /** Próxima página (cursor nas pastas reais, offset nas virtuais); devolve quantas linhas vieram. */
  const loadPage = useCallback(async (offset: number) => {
    if (role) {
      if (cursor.current === null) return 0;
      const g = gen.current;
      const seq = deltaSeq.current;
      const pg = await api.listPage(role, cursor.current, PAGE_MORE, sortParam(sortRef.current));
      if (gen.current !== g || folderRef.current !== folder) return 0;
      cursor.current = pg.next;
      pg.items.forEach((m) => known.current?.add(m.id));
      setMessages((l) => {
        const have = new Set(l.map((m) => m.id));
        return [...l, ...pg.items.filter((m) => !have.has(m.id) && !pending.current.has(m.id))];
      });
      setMore(pg.next !== null);
      // Delta chegou com a página em voo: ela pode trazer de volta uma linha removida ou não conter uma chegada; reconcilia do início.
      if (deltaSeq.current !== seq) void reload(known.current?.size ?? PAGE);
      return pg.items.length;
    }
    const g = gen.current;
    const more = await api.list(folder, PAGE_MORE, offset, sortParam(sortRef.current));
    if (gen.current !== g || folderRef.current !== folder) return 0;
    more.forEach((m) => known.current?.add(m.id));
    setMessages((l) => (l.length === offset ? [...l, ...more.filter((m) => !pending.current.has(m.id))] : l));
    setMore(more.length === PAGE_MORE);
    return more.length;
  }, [folder, role, pending, reload]);

  /**
   * Aplica o evento `mail-delta` por id, sem recarregar a lista. Devolve false quando a pasta aberta não pagina por cursor
   * (virtuais): quem chamou cai no `mail-changed`, que recarrega.
   */
  const applyDelta = useCallback(async (d: MailDelta) => {
    if (!role) return false;
    const f = folder;
    // Delta só de corpos (pré-busca) não põe nem tira linha: uma página em voo continua valendo, sem recarga.
    if (!d.bodiesOnly) deltaSeq.current++;
    // Fora da ordem por data não dá para decidir a posição sem a chave de ordem do servidor: recarrega o trecho já
    // carregado, que volta na ordem certa (a chegada entra no lugar dela ou fica para a página seguinte).
    if (!isDefaultSort(sortRef.current) && !d.bodiesOnly) {
      await reload(Math.max(known.current?.size ?? PAGE, PAGE));
      return true;
    }
    const asked = new Set([...d.inserted, ...d.changed]);
    const removed = new Set(d.removed);
    const got = asked.size ? await api.summaries([...asked]) : [];
    if (folderRef.current !== f) return true;
    const fresh = new Map(got.filter((m) => m.role === role && !pending.current.has(m.id)).map((m) => [m.id, m]));
    const arrived = d.inserted.filter((id) => fresh.has(id) && !known.current?.has(id));
    fresh.forEach((_, id) => known.current?.add(id));
    removed.forEach((id) => known.current?.delete(id));
    setMessages((prev) => applyDeltaToList(prev, fresh, asked, removed, moreRef.current));
    flash(arrived);
    afterLoad();
    return true;
  }, [folder, role, pending, afterLoad, reload]);

  const resetKnown = useCallback(() => { known.current = null; }, []);

  // Trocou a ordem: a lista inteira muda de posição. Recarrega do começo (sem destacar tudo como "novo").
  const sortKey = encodeSort(sort);
  const lastSort = useRef(sortKey);
  useEffect(() => {
    if (lastSort.current === sortKey) return;
    lastSort.current = sortKey;
    known.current = null;
    reload().catch(() => {});
  }, [sortKey, reload]);

  /**
   * Troca a lista inteira pela primeira página de `view` (ou a esvazia, se ela ainda não chegou).
   * Páginas, recargas e deltas em voo da pasta anterior passam a ser descartados; a recarga da pasta nova,
   * que vem em seguida, cobre o que mudou enquanto a página vinha. `first` tem de ter sido pedida na ordem atual.
   */
  const replace = useCallback((view: View, first: FirstPage | null) => {
    gen.current++;
    folderRef.current = view;
    cursor.current = first?.next ?? null;
    setMessages(first ? first.items.filter((m) => !pending.current.has(m.id)) : []);
    setLoadedSort(sortRef.current);
    setMore(first?.more ?? true);
    setLoaded(!!first);
  }, [pending]);

  return { messages, setMessages, results, setResults, hasMore, freshIds, reload, loadPage, applyDelta, resetKnown, replace, loadedSort, loaded };
}
