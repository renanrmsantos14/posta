// Painel flutuante da barra do editor (menus, paleta, grade de tabela, link). Vai para o `body` com posição fixa: o
// painel de escrita maximizado usa `transform`, que prenderia um `position: fixed` interno e cortaria o painel.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Quantos painéis há acima deste (um menu aberto de dentro do "Mais" é mais fundo que o "Mais"). */
const Depth = createContext(0);

const EXIT_MS = 110;
const GAP = 6;
const MARGIN = 8;

interface Props {
  open: boolean;
  onClose: () => void;
  /** Botão que abriu: o painel se alinha a ele e um clique nele não conta como "fora". */
  anchor: React.RefObject<HTMLElement | null>;
  label: string;
  role?: "menu" | "listbox" | "dialog";
  className?: string;
  /** Aberto pelo teclado: o foco entra no primeiro item. Com o mouse, o foco fica no texto. */
  focusFirst?: boolean;
  children: React.ReactNode;
}

interface Place { left: number; top: number; up: boolean; maxHeight: number }

const ITEMS = 'button:not(:disabled), input, [tabindex="0"]';

export function Popover({ open, onClose, anchor, label, role = "dialog", className, focusFirst, children }: Props) {
  const depth = useContext(Depth) + 1;
  const ref = useRef<HTMLDivElement>(null);
  // Continua montado durante a saída, para a animação terminar.
  const [shown, setShown] = useState(open);
  const [place, setPlace] = useState<Place | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (open) { setShown(true); return; }
    const t = setTimeout(() => { setShown(false); setPlace(null); }, EXIT_MS);
    return () => clearTimeout(t);
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !shown) return;
    const fit = () => {
      const a = anchor.current?.getBoundingClientRect();
      const el = ref.current;
      if (!a || !el) return;
      const w = el.offsetWidth, h = el.scrollHeight;
      const below = window.innerHeight - a.bottom - GAP - MARGIN;
      const above = a.top - GAP - MARGIN;
      const up = below < Math.min(h, 220) && above > below;
      const maxHeight = Math.max(120, up ? above : below);
      const left = Math.max(MARGIN, Math.min(a.left, window.innerWidth - w - MARGIN));
      const top = up ? Math.max(MARGIN, a.top - GAP - Math.min(h, maxHeight)) : a.bottom + GAP;
      setPlace((p) => (p && p.left === left && p.top === top && p.up === up && p.maxHeight === maxHeight ? p : { left, top, up, maxHeight }));
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (ref.current) ro.observe(ref.current);
    window.addEventListener("resize", fit);
    window.addEventListener("scroll", fit, true);
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); window.removeEventListener("scroll", fit, true); };
  }, [open, shown, anchor]);

  useEffect(() => {
    if (!open) return;
    const deeper = (n: Element | null) => Number(n?.closest<HTMLElement>(".pop")?.dataset.depth ?? 0);
    const away = (e: PointerEvent) => {
      const t = e.target as Element;
      // Clique dentro deste painel, de um painel aberto a partir dele, ou no botão que o abriu.
      if (ref.current?.contains(t) || deeper(t) > depth || anchor.current?.contains(t)) return;
      close.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Só o painel mais fundo fecha a cada Esc.
      const top = Math.max(...Array.from(document.querySelectorAll<HTMLElement>(".pop:not([data-leaving])"), (p) => Number(p.dataset.depth)));
      if (top > depth) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close.current();
      if (ref.current?.contains(document.activeElement)) anchor.current?.focus();
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("pointerdown", away, true); window.removeEventListener("keydown", key, true); };
  }, [open, depth, anchor]);

  useEffect(() => {
    if (!open || !place) return;
    const el = ref.current;
    // `autoFocus` do React não serve aqui: o painel nasce invisível (sem posição) e o navegador recusa o foco.
    const first = el?.querySelector<HTMLInputElement>("[data-autofocus]");
    if (first) { first.focus(); first.select?.(); return; }
    if (focusFirst) {
      (el?.querySelector<HTMLElement>('[aria-selected="true"], [aria-checked="true"]') ?? el?.querySelector<HTMLElement>(ITEMS))?.focus();
    }
    // Só quando o painel ganha posição pela primeira vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, !!place]);

  /** Setas andam pelos itens; em grade (paleta, tabela) cada componente trata as próprias setas. */
  function onKeyDown(e: React.KeyboardEvent) {
    // O painel mora no `body`: sem isto, as teclas chegariam aos atalhos globais do app (setas, letras).
    e.stopPropagation();
    if (e.defaultPrevented || (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End")) return;
    if ((e.target as HTMLElement).matches("input")) return;
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>(ITEMS) ?? []).filter((i) => i.closest(".pop") === ref.current);
    if (!items.length) return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  }

  if (!shown) return null;
  return createPortal(
    <Depth.Provider value={depth}>
      <div ref={ref} className={`pop ${className ?? ""}`} role={role} aria-label={label} data-depth={depth}
        data-leaving={!open || undefined} data-up={place?.up || undefined}
        style={place ? { left: place.left, top: place.top, maxHeight: place.maxHeight } : { left: 0, top: 0, visibility: "hidden" }}
        // O clique num item não tira o cursor do texto; campos de texto do painel recebem o foco normalmente.
        onMouseDown={(e) => { if (!(e.target as HTMLElement).closest("input, textarea")) e.preventDefault(); }}
        onKeyDown={onKeyDown}>
        {children}
      </div>
    </Depth.Provider>,
    document.body,
  );
}
