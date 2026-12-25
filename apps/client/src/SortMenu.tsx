// "Ordenar por": botão discreto no topo da lista e os itens do menu (chave e direção, com marca na opção ativa).
import { ArrowDown, ArrowUp, ArrowsDownUp } from "@phosphor-icons/react";
import type { MenuItem } from "./ContextMenu";
import { DIR_LABEL, SORT_KEYS, SORT_LABEL, isDefaultSort, type SortKey, type SortSpec } from "./listSort";

/** Direção natural de cada chave ao escolhê-la: recentes e maiores primeiro, A → Z para texto. */
const NATURAL_DESC: Record<SortKey, boolean> = { date: true, sender: false, subject: false, size: true };

export function sortMenuItems(sort: SortSpec, pick: (s: SortSpec) => void): MenuItem[] {
  return [
    ...SORT_KEYS.map<MenuItem>((key) => ({
      label: SORT_LABEL[key],
      checked: sort.key === key,
      onSelect: () => pick(sort.key === key ? sort : { key, desc: NATURAL_DESC[key] }),
    })),
    { separator: true },
    ...[false, true].map<MenuItem>((desc) => ({
      label: DIR_LABEL[sort.key][desc ? 1 : 0],
      checked: sort.desc === desc,
      onSelect: () => pick({ key: sort.key, desc }),
    })),
  ];
}

/** Ícone sozinho na ordem padrão; fora dela mostra a ordem ativa ("Remetente ↑"), para ninguém estranhar a lista. */
export function SortButton({ sort, onOpen }: { sort: SortSpec; onOpen: (x: number, y: number) => void }) {
  const def = isDefaultSort(sort);
  const dir = DIR_LABEL[sort.key][sort.desc ? 1 : 0];
  const Arrow = sort.desc ? ArrowDown : ArrowUp;
  return (
    <button type="button" className="sort-btn" data-active={!def || undefined} aria-haspopup="menu"
      aria-label={`Ordenar por: ${SORT_LABEL[sort.key]}, ${dir}`} title={`Ordenar por: ${SORT_LABEL[sort.key]} · ${dir}`}
      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onOpen(r.left, r.bottom + 4); }}>
      <ArrowsDownUp size={14} weight="bold" aria-hidden />
      {!def && <span className="sort-label">{SORT_LABEL[sort.key]}<Arrow size={11} weight="bold" aria-hidden /></span>}
    </button>
  );
}
