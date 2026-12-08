// Barra de formatação do editor. Mostra o que cabe na largura, por prioridade; o resto fica no "Mais".
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowArcLeft, ArrowArcRight, CaretDown, Check, DotsThree, Eraser, Highlighter, Image as ImageIcon, LinkBreak, LinkSimple, ListBullets,
  ListNumbers, Minus, Palette, Quotes, Sun, Table as TableIcon, TextAlignCenter, TextAlignJustify, TextAlignLeft, TextAlignRight, TextB,
  TextIndent, TextItalic, TextOutdent, TextStrikethrough, TextSubscript, TextSuperscript, TextUnderline,
} from "@phosphor-icons/react";
import type { Align, Block, EditorState } from "./commands";
import { FONTS, SIZES, fontLabel } from "./fonts";
import { Popover } from "./Popover";

export interface LinkInfo { url: string; text: string; existing: boolean }

/** O que a barra pede ao editor. Cada chamada já devolve o foco e a seleção ao texto e entra no desfazer. */
export interface ToolbarActions {
  exec: (cmd: string) => void;
  undo: () => void;
  redo: () => void;
  fontFamily: (family: string) => void;
  fontSize: (pt: number) => void;
  textColor: (color: string | null) => void;
  highlight: (color: string | null) => void;
  block: (block: Block) => void;
  quote: () => void;
  clear: () => void;
  rule: () => void;
  table: (rows: number, cols: number) => void;
  pickImage: () => void;
  linkInfo: () => LinkInfo;
  /** Devolve a mensagem de erro, ou null se aplicou. */
  applyLink: (url: string, text: string) => string | null;
  removeLink: () => void;
}

export interface ToolbarHandle { openLink: () => void }

interface Props {
  state: EditorState;
  act: ToolbarActions;
  /** Tema escuro: `true`/`false` é o estado do "fundo claro"; `null` esconde a opção (tema já é claro). */
  light: boolean | null;
  onLight: () => void;
}

const mac = /Mac|iPhone|iPad/.test(navigator.platform);
const mod = mac ? "⌘" : "Ctrl+";

// Larguras que o CSS garante (editor.css); a barra decide o que cabe por elas, sem medir cada botão.
const BTN = 30, FONT = 102, SIZE = 54, SPLIT = 44, DROP = 42, SEP = 9, MORE = 30 + SEP;

function usePop() {
  const [open, setOpen] = useState(false);
  const [kb, setKb] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return {
    open, kb, ref,
    // `detail` 0 é clique vindo do teclado (Enter ou espaço no botão).
    toggle: (e: React.MouseEvent) => { setKb(e.detail === 0); setOpen((o) => !o); },
    show: () => { setKb(true); setOpen(true); },
    close: () => setOpen(false),
  };
}

const keep = (e: React.MouseEvent) => e.preventDefault();

function Btn({ label, keys, pressed, disabled, onClick, children }: {
  label: string; keys?: string; pressed?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode;
}) {
  return (
    <button type="button" className="tb-btn" aria-label={label} title={keys ? `${label} (${keys})` : label} aria-pressed={pressed}
      disabled={disabled} onMouseDown={keep} onClick={onClick}>
      {children}
    </button>
  );
}

interface Option<T> { value: T; label: string; icon?: React.ReactNode; style?: React.CSSProperties }

function Dropdown<T extends string | number>({ label, shown, value, options, onPick, className }: {
  label: string; shown: React.ReactNode; value: T | null; options: Option<T>[]; onPick: (v: T) => void; className: string;
}) {
  const pop = usePop();
  return (
    <>
      <button ref={pop.ref} type="button" className={`tb-drop ${className}`} aria-label={label} title={label} aria-haspopup="listbox"
        aria-expanded={pop.open} onMouseDown={keep} onClick={pop.toggle}>
        <span className="tb-drop-value">{shown}</span>
        <CaretDown size={10} weight="bold" aria-hidden />
      </button>
      <Popover open={pop.open} onClose={pop.close} anchor={pop.ref} label={label} role="listbox" focusFirst={pop.kb} className="pop-list">
        {options.map((o) => (
          <button key={o.value} type="button" role="option" className="pop-item" aria-selected={o.value === value} style={o.style}
            onClick={() => { pop.close(); onPick(o.value); }}>
            {o.icon}
            <span>{o.label}</span>
            {o.value === value && <Check size={13} weight="bold" className="pop-check" aria-hidden />}
          </button>
        ))}
      </Popover>
    </>
  );
}

// ---------- Cores ----------

// Paleta do Office: a linha de cores do tema, cinco de tons e a linha de cores padrão.
const TEXT_COLORS = [
  "#FFFFFF", "#000000", "#E7E6E6", "#44546A", "#4472C4", "#ED7D31", "#A5A5A5", "#FFC000", "#5B9BD5", "#70AD47",
  "#F2F2F2", "#7F7F7F", "#D0CECE", "#D6DCE4", "#D9E2F3", "#FBE5D5", "#EDEDED", "#FFF2CC", "#DEEBF6", "#E2EFD9",
  "#D8D8D8", "#595959", "#AEABAB", "#ADB9CA", "#B4C6E7", "#F7CBAC", "#DBDBDB", "#FEE599", "#BDD7EE", "#C5E0B3",
  "#BFBFBF", "#3F3F3F", "#757070", "#8496B0", "#8EAADB", "#F4B183", "#C9C9C9", "#FFD965", "#9CC3E5", "#A8D08D",
  "#A5A5A5", "#262626", "#3A3838", "#323F4F", "#2F5496", "#C55A11", "#7B7B7B", "#BF9000", "#2E75B5", "#538135",
  "#7F7F7F", "#0C0C0C", "#171616", "#222A35", "#1F3864", "#833C0B", "#525252", "#7F6000", "#1E4E79", "#375623",
];
const STANDARD: [string, string][] = [
  ["#C00000", "Vermelho escuro"], ["#FF0000", "Vermelho"], ["#FFC000", "Laranja"], ["#FFFF00", "Amarelo"], ["#92D050", "Verde claro"],
  ["#00B050", "Verde"], ["#00B0F0", "Azul claro"], ["#0070C0", "Azul"], ["#002060", "Azul escuro"], ["#7030A0", "Roxo"],
];
const HILITES: [string, string][] = [
  ["#FFFF00", "Amarelo"], ["#00FF00", "Verde vivo"], ["#00FFFF", "Turquesa"], ["#FF00FF", "Rosa"], ["#FFC000", "Laranja"],
  ["#FF0000", "Vermelho"], ["#0000FF", "Azul"], ["#008080", "Verde-azulado"], ["#808080", "Cinza"], ["#C0C0C0", "Cinza claro"],
  ["#FFF2CC", "Amarelo claro"], ["#FEE599", "Amarelo suave"], ["#E2EFD9", "Verde claro"], ["#C5E0B3", "Verde suave"], ["#DEEBF6", "Azul claro"],
  ["#BDD7EE", "Azul suave"], ["#FBE5D5", "Pêssego"], ["#F7CBAC", "Pêssego suave"], ["#EAD1DC", "Rosa claro"], ["#D9D2E9", "Lilás claro"],
];

const HEX = /^#[0-9a-f]{6}$/i;

function stored(key: string, fallback: string): string {
  try { const v = localStorage.getItem(key); return v && HEX.test(v) ? v : fallback; } catch { return fallback; }
}
function storedList(key: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(v) ? v.filter((c) => typeof c === "string" && HEX.test(c)).slice(0, 10) : []; }
  catch { return []; }
}
const save = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* sem armazenamento: só não lembra */ } };

/** Grade de amostras; as setas andam pela grade. */
function Swatches({ colors, cols, onPick, current }: { colors: [string, string][]; cols: number; onPick: (c: string) => void; current?: string }) {
  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (!step) return;
    const all = Array.from(e.currentTarget.querySelectorAll("button"));
    const next = all[all.indexOf(document.activeElement as HTMLButtonElement) + step];
    // Na borda da grade, as setas para cima e para baixo seguem para os outros itens do painel.
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    next.focus();
  }
  return (
    <div className="swatches" onKeyDown={onKeyDown}>
      {colors.map(([c, name], i) => (
        <button key={`${c}-${i}`} type="button" className="swatch" style={{ background: c }} aria-label={name} title={name}
          aria-pressed={current?.toLowerCase() === c.toLowerCase() || undefined} onClick={() => onPick(c)} />
      ))}
    </div>
  );
}

function ColorButton({ kind, onPick }: { kind: "text" | "hilite"; onPick: (c: string | null) => void }) {
  const text = kind === "text";
  const label = text ? "Cor da fonte" : "Cor de realce";
  const lastKey = `posta-editor-${kind}`, recentKey = `posta-editor-${kind}-recent`;
  const [last, setLast] = useState(() => stored(lastKey, text ? "#C00000" : "#FFFF00"));
  const [recent, setRecent] = useState(() => storedList(recentKey));
  const [custom, setCustom] = useState(last);
  const pop = usePop();

  function pick(color: string | null) {
    pop.close();
    if (color) {
      const c = color.toUpperCase();
      setLast(c);
      save(lastKey, c);
      const list = [c, ...recent.filter((r) => r !== c)].slice(0, 10);
      setRecent(list);
      save(recentKey, JSON.stringify(list));
    }
    onPick(color);
  }

  return (
    <span className="tb-split">
      <button type="button" className="tb-btn tb-color" aria-label={`${label}: aplicar ${last}`} title={label} onMouseDown={keep} onClick={() => onPick(last)}>
        {text ? <span className="tb-a" aria-hidden>A</span> : <Highlighter size={14} weight="bold" aria-hidden />}
        <i style={{ background: last }} aria-hidden />
      </button>
      <button ref={pop.ref} type="button" className="tb-caret" aria-label={`${label}: escolher`} title={`${label}: escolher`} aria-haspopup="dialog"
        aria-expanded={pop.open} onMouseDown={keep} onClick={pop.toggle}>
        <CaretDown size={9} weight="bold" aria-hidden />
      </button>
      <Popover open={pop.open} onClose={pop.close} anchor={pop.ref} label={label} focusFirst={pop.kb} className="pop-colors">
        <button type="button" className="pop-item" onClick={() => pick(null)}>
          <span className="swatch-auto" data-none={!text || undefined} aria-hidden />
          <span>{text ? "Automática" : "Sem realce"}</span>
        </button>
        {text ? (
          <>
            <Swatches colors={TEXT_COLORS.map((c) => [c, c])} cols={10} onPick={pick} current={last} />
            <p className="pop-label">Cores padrão</p>
            <Swatches colors={STANDARD} cols={10} onPick={pick} current={last} />
          </>
        ) : (
          <Swatches colors={HILITES} cols={10} onPick={pick} current={last} />
        )}
        {recent.length > 0 && (
          <>
            <p className="pop-label">Recentes</p>
            <Swatches colors={recent.map((c) => [c, c])} cols={10} onPick={pick} />
          </>
        )}
        <form className="pop-custom" onSubmit={(e) => { e.preventDefault(); if (HEX.test(custom)) pick(custom); }}>
          <label className="color-well" title="Mais cores">
            <Palette size={14} weight="bold" aria-hidden />
            <input type="color" aria-label="Mais cores" value={HEX.test(custom) ? custom : "#000000"} onChange={(e) => setCustom(e.target.value.toUpperCase())} />
            <i style={{ background: HEX.test(custom) ? custom : "transparent" }} aria-hidden />
          </label>
          <input type="text" className="pop-input" aria-label="Código da cor" value={custom} maxLength={7} spellCheck={false}
            aria-invalid={!HEX.test(custom) || undefined} onChange={(e) => setCustom(e.target.value.trim())} />
          <button type="submit" className="btn small" disabled={!HEX.test(custom)}>Aplicar</button>
        </form>
      </Popover>
    </span>
  );
}

// ---------- Tabela ----------

const GRID_COLS = 8, GRID_ROWS = 7;

function TableButton({ onInsert }: { onInsert: (rows: number, cols: number) => void }) {
  const pop = usePop();
  const [size, setSize] = useState({ r: 0, c: 0 });
  const insert = (r: number, c: number) => { pop.close(); setSize({ r: 0, c: 0 }); onInsert(r, c); };

  function onKeyDown(e: React.KeyboardEvent) {
    const d = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key];
    if (d) {
      e.preventDefault();
      e.stopPropagation();
      setSize((s) => ({ r: Math.max(1, Math.min(GRID_ROWS, (s.r || 1) + (s.r ? d[0] : 0))), c: Math.max(1, Math.min(GRID_COLS, (s.c || 1) + (s.c ? d[1] : 0))) }));
    } else if (e.key === "Enter" && size.r) {
      e.preventDefault();
      insert(size.r, size.c);
    }
  }

  return (
    <>
      <button ref={pop.ref} type="button" className="tb-btn" aria-label="Inserir tabela" title="Inserir tabela" aria-haspopup="dialog" aria-expanded={pop.open}
        onMouseDown={keep} onClick={(e) => { setSize({ r: 0, c: 0 }); pop.toggle(e); }}>
        <TableIcon size={15} weight="bold" />
      </button>
      <Popover open={pop.open} onClose={pop.close} anchor={pop.ref} label="Inserir tabela" focusFirst={pop.kb} className="pop-table">
        <div className="tgrid" tabIndex={0} role="application" aria-label={`Tamanho da tabela: ${size.c || 1} colunas por ${size.r || 1} linhas. Setas mudam, Enter insere.`}
          style={{ gridTemplateColumns: `repeat(${GRID_COLS}, 1fr)` }} onKeyDown={onKeyDown} onFocus={() => setSize((s) => (s.r ? s : { r: 1, c: 1 }))}
          onPointerLeave={() => setSize({ r: 0, c: 0 })}>
          {Array.from({ length: GRID_ROWS * GRID_COLS }, (_, i) => {
            const r = Math.floor(i / GRID_COLS) + 1, c = (i % GRID_COLS) + 1;
            return <span key={i} className="tcell" data-on={(r <= size.r && c <= size.c) || undefined} onPointerEnter={() => setSize({ r, c })} onClick={() => insert(r, c)} />;
          })}
        </div>
        <p className="tgrid-label" aria-hidden>
          {size.r ? <><b>{size.c} × {size.r}</b> colunas × linhas</> : "Escolha o tamanho"}
        </p>
      </Popover>
    </>
  );
}

// ---------- Link ----------

function LinkForm({ info, act, onDone }: { info: LinkInfo; act: ToolbarActions; onDone: () => void }) {
  const [url, setUrl] = useState(info.url);
  const [text, setText] = useState(info.text);
  const [error, setError] = useState("");
  return (
    <form className="pop-form" onSubmit={(e) => {
      e.preventDefault();
      const problem = act.applyLink(url, text);
      if (problem) setError(problem); else onDone();
    }}>
      <label className="pop-field">
        <span>Endereço</span>
        <input data-autofocus type="text" className="pop-input" value={url} placeholder="https://exemplo.com" spellCheck={false}
          aria-invalid={!!error || undefined} onChange={(e) => { setUrl(e.target.value); setError(""); }} />
      </label>
      <label className="pop-field">
        <span>Texto</span>
        <input type="text" className="pop-input" value={text} placeholder="O que aparece na mensagem" onChange={(e) => setText(e.target.value)} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="pop-actions">
        {info.existing && (
          <button type="button" className="btn small ghost" onClick={() => { onDone(); act.removeLink(); }}>
            <LinkBreak size={14} weight="bold" /> Remover
          </button>
        )}
        <button type="submit" className="btn small primary" disabled={!url.trim()}>{info.existing ? "Atualizar" : "Inserir"}</button>
      </div>
    </form>
  );
}

// ---------- Barra ----------

const ALIGNS: Option<Align>[] = [
  { value: "left", label: "À esquerda", icon: <TextAlignLeft size={15} weight="bold" /> },
  { value: "center", label: "Centralizado", icon: <TextAlignCenter size={15} weight="bold" /> },
  { value: "right", label: "À direita", icon: <TextAlignRight size={15} weight="bold" /> },
  { value: "justify", label: "Justificado", icon: <TextAlignJustify size={15} weight="bold" /> },
];
const ALIGN_CMD: Record<Align, string> = { left: "justifyLeft", center: "justifyCenter", right: "justifyRight", justify: "justifyFull" };

const BLOCKS: Option<Block>[] = [
  { value: "div", label: "Normal" },
  { value: "h1", label: "Título 1", style: { fontSize: 20, fontWeight: 600 } },
  { value: "h2", label: "Título 2", style: { fontSize: 17, fontWeight: 600 } },
  { value: "h3", label: "Título 3", style: { fontSize: 15, fontWeight: 600 } },
  { value: "pre", label: "Código", style: { fontFamily: "var(--mono)" } },
];

interface Item { id: string; group: number; prio: number; w: number; node: React.ReactNode }

/** Entram as faixas de prioridade, da mais importante para a menos, enquanto couberem. */
function fit(items: Item[], avail: number): Set<string> {
  const chosen = new Set<string>();
  const width = () => {
    let w = MORE, last = -1;
    for (const it of items) {
      if (!chosen.has(it.id)) continue;
      w += it.w + (last !== -1 && it.group !== last ? SEP : 0);
      last = it.group;
    }
    return w;
  };
  for (const prio of Array.from(new Set(items.map((i) => i.prio))).sort((a, b) => a - b)) {
    const tier = items.filter((i) => i.prio === prio);
    tier.forEach((i) => chosen.add(i.id));
    if (prio === 0 || width() <= avail) continue;
    // A faixa não coube inteira: fica o que couber dela, na ordem da barra, e as faixas seguintes vão para o "Mais".
    tier.forEach((i) => chosen.delete(i.id));
    for (const it of tier) {
      chosen.add(it.id);
      if (width() > avail) chosen.delete(it.id);
    }
    break;
  }
  return chosen;
}

export const Toolbar = forwardRef<ToolbarHandle, Props>(function Toolbar({ state, act, light, onLight }, handle) {
  const bar = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(0);
  const more = usePop();
  const link = usePop();
  const [linkInfo, setLinkInfo] = useState<LinkInfo>({ url: "", text: "", existing: false });

  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const measure = () => { const cs = getComputedStyle(el); setAvail(Math.floor(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight))); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const openLink = (e?: React.MouseEvent) => {
    if (link.open) return link.close();
    setLinkInfo(act.linkInfo());
    if (e) link.toggle(e); else link.show();
  };
  useImperativeHandle(handle, () => ({ openLink: () => openLink() }));

  const font = FONTS.find((f) => f.label.toLowerCase() === state.font.toLowerCase());
  const alignIcon = ALIGNS.find((a) => a.value === state.align)?.icon;

  const items: Item[] = [
    { id: "undo", group: 0, prio: 6, w: BTN, node: <Btn label="Desfazer" keys={`${mod}Z`} disabled={!state.canUndo} onClick={act.undo}><ArrowArcLeft size={15} weight="bold" /></Btn> },
    { id: "redo", group: 0, prio: 6, w: BTN, node: <Btn label="Refazer" keys={mac ? "⌘⇧Z" : "Ctrl+Y"} disabled={!state.canRedo} onClick={act.redo}><ArrowArcRight size={15} weight="bold" /></Btn> },
    { id: "font", group: 1, prio: 4, w: FONT, node: (
      <Dropdown label="Fonte" className="tb-font" shown={state.font ? fontLabel(state.font) : "Fonte"} value={font?.family ?? null}
        options={FONTS.map((f) => ({ value: f.family, label: f.label, style: { fontFamily: f.family } }))} onPick={act.fontFamily} />
    ) },
    { id: "size", group: 1, prio: 3, w: SIZE, node: (
      <Dropdown label="Tamanho da fonte" className="tb-size" shown={state.size ?? "–"} value={state.size}
        options={SIZES.map((s) => ({ value: s, label: String(s) }))} onPick={act.fontSize} />
    ) },
    { id: "bold", group: 2, prio: 0, w: BTN, node: <Btn label="Negrito" keys={`${mod}B`} pressed={state.bold} onClick={() => act.exec("bold")}><TextB size={15} weight="bold" /></Btn> },
    { id: "italic", group: 2, prio: 0, w: BTN, node: <Btn label="Itálico" keys={`${mod}I`} pressed={state.italic} onClick={() => act.exec("italic")}><TextItalic size={15} weight="bold" /></Btn> },
    { id: "underline", group: 2, prio: 0, w: BTN, node: <Btn label="Sublinhado" keys={`${mod}U`} pressed={state.underline} onClick={() => act.exec("underline")}><TextUnderline size={15} weight="bold" /></Btn> },
    { id: "strike", group: 2, prio: 6, w: BTN, node: <Btn label="Tachado" pressed={state.strike} onClick={() => act.exec("strikeThrough")}><TextStrikethrough size={15} weight="bold" /></Btn> },
    { id: "color", group: 3, prio: 1, w: SPLIT, node: <ColorButton kind="text" onPick={act.textColor} /> },
    { id: "hilite", group: 3, prio: 1, w: SPLIT, node: <ColorButton kind="hilite" onPick={act.highlight} /> },
    { id: "ul", group: 4, prio: 2, w: BTN, node: <Btn label="Lista com marcadores" pressed={state.ul} onClick={() => act.exec("insertUnorderedList")}><ListBullets size={15} weight="bold" /></Btn> },
    { id: "ol", group: 4, prio: 2, w: BTN, node: <Btn label="Lista numerada" pressed={state.ol} onClick={() => act.exec("insertOrderedList")}><ListNumbers size={15} weight="bold" /></Btn> },
    { id: "outdent", group: 4, prio: 8, w: BTN, node: <Btn label="Diminuir recuo" onClick={() => act.exec("outdent")}><TextOutdent size={15} weight="bold" /></Btn> },
    { id: "indent", group: 4, prio: 8, w: BTN, node: <Btn label="Aumentar recuo" onClick={() => act.exec("indent")}><TextIndent size={15} weight="bold" /></Btn> },
    { id: "align", group: 5, prio: 4, w: DROP, node: (
      <Dropdown label="Alinhamento" className="tb-align" shown={alignIcon} value={state.align} options={ALIGNS} onPick={(a) => act.exec(ALIGN_CMD[a])} />
    ) },
    { id: "link", group: 6, prio: 1, w: BTN, node: (
      <button ref={link.ref} type="button" className="tb-btn" aria-label="Link" title={`Link (${mod}K)`} aria-pressed={state.inLink} aria-haspopup="dialog"
        aria-expanded={link.open} onMouseDown={keep} onClick={openLink}>
        <LinkSimple size={15} weight="bold" />
      </button>
    ) },
    { id: "image", group: 6, prio: 2, w: BTN, node: <Btn label="Inserir imagem" onClick={act.pickImage}><ImageIcon size={15} weight="bold" /></Btn> },
    { id: "table", group: 6, prio: 3, w: BTN, node: <TableButton onInsert={act.table} /> },
    { id: "quote", group: 7, prio: 8, w: BTN, node: <Btn label="Citação" pressed={state.block === "blockquote"} onClick={act.quote}><Quotes size={15} weight="bold" /></Btn> },
    { id: "rule", group: 7, prio: 8, w: BTN, node: <Btn label="Linha horizontal" onClick={act.rule}><Minus size={15} weight="bold" /></Btn> },
    { id: "clear", group: 7, prio: 5, w: BTN, node: <Btn label="Limpar formatação" onClick={act.clear}><Eraser size={15} weight="bold" /></Btn> },
  ];

  const visible = fit(items, avail);
  const shown = items.filter((i) => visible.has(i.id));
  const hidden = items.filter((i) => !visible.has(i.id));

  return (
    <div ref={bar} className="tb" role="toolbar" aria-label="Formatação">
      {shown.map((it, i) => (
        <span key={it.id} className="tb-item" data-sep={(i > 0 && shown[i - 1].group !== it.group) || undefined}>{it.node}</span>
      ))}
      <span className="tb-item tb-more" data-sep>
        <button ref={more.ref} type="button" className="tb-btn" aria-label="Mais formatação" title="Mais formatação" aria-haspopup="dialog" aria-expanded={more.open}
          onMouseDown={keep} onClick={more.toggle}>
          <DotsThree size={17} weight="bold" />
        </button>
      </span>
      <Popover open={more.open} onClose={more.close} anchor={more.ref} label="Mais formatação" focusFirst={more.kb} className="pop-more">
        {hidden.length > 0 && <div className="tb-wrap">{hidden.map((it) => <span key={it.id} className="tb-item">{it.node}</span>)}</div>}
        <div className="tb-wrap">
          <Dropdown label="Estilo do parágrafo" className="tb-block" shown={BLOCKS.find((b) => b.value === state.block)?.label ?? "Normal"}
            value={state.block} options={BLOCKS} onPick={act.block} />
          <Btn label="Subscrito" pressed={state.sub} onClick={() => act.exec("subscript")}><TextSubscript size={15} weight="bold" /></Btn>
          <Btn label="Sobrescrito" pressed={state.sup} onClick={() => act.exec("superscript")}><TextSuperscript size={15} weight="bold" /></Btn>
        </div>
        {light !== null && (
          <button type="button" className="pop-item pop-check-item" role="menuitemcheckbox" aria-checked={light} onClick={onLight}>
            <Sun size={15} weight="bold" aria-hidden />
            <span>Escrever em fundo claro</span>
            {light && <Check size={13} weight="bold" className="pop-check" aria-hidden />}
          </button>
        )}
      </Popover>
      {/* Com o botão de link escondido no "Mais", o formulário abre a partir do próprio "Mais". */}
      <Popover open={link.open} onClose={link.close} anchor={visible.has("link") ? link.ref : more.ref} label="Link" className="pop-link">
        <LinkForm info={linkInfo} act={act} onDone={link.close} />
      </Popover>
    </div>
  );
});
