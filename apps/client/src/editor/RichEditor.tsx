// Editor de texto formatado: o corpo da mensagem e as assinaturas. Um `contentEditable` com barra de formatação,
// desfazer próprio, tabela, imagem embutida e link. O HTML que entra e o que é colado passam pela limpeza de richtext.ts.
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { ColumnsPlusLeft, ColumnsPlusRight, RowsPlusBottom, RowsPlusTop, Trash } from "@phosphor-icons/react";
import { escapeHtml, sanitizeHtml, type OutFont } from "../richtext";
import { toast } from "../toast";
import * as cmd from "./commands";
import { SIZES, firstFamily } from "./fonts";
import { History } from "./history";
import { Toolbar, type ToolbarActions, type ToolbarHandle } from "./Toolbar";
import "./editor.css";

export interface RichEditorHandle {
  root: () => HTMLDivElement | null;
  /** Põe o cursor no começo (padrão) ou no fim do texto. */
  focus: (where?: "start" | "end") => void;
  /** Insere no cursor; sem cursor no texto, no começo. */
  insertHtml: (html: string) => void;
  /** Alteração feita direto no DOM (trocar a assinatura): entra no desfazer e avisa `onChange`, sem roubar o foco. */
  mutate: (fn: (root: HTMLDivElement) => void) => void;
}

interface Props {
  /** HTML já limpo (sanitizeHtml). Lido só na montagem: para trocar o conteúdo, monte de novo com outra `key`. */
  initialHtml: string;
  /** A cada alteração, com o HTML e o nó do editor (para derivar o texto simples sem reler o HTML). */
  onChange: (html: string, root: HTMLDivElement) => void;
  label: string;
  /** Fonte padrão: o que o texto sem formatação usa aqui e na mensagem enviada. */
  font: OutFont;
  className?: string;
  placeholder?: string;
  /** Maior lado, em pixels, de uma imagem inserida; acima disso ela é reduzida. */
  imageMax?: number;
  /** Arquivo de imagem solto no texto entra embutido. Desligado, o arrasto sobe para quem contém o editor (anexar). */
  dropImages?: boolean;
}

const mac = /Mac|iPhone|iPad/.test(navigator.platform);
const LIGHT_KEY = "posta-editor-light";
const SPACE = /^[\s ]$/;
const URL_ONLY = /^https?:\/\/\S+$/i;

const isDark = () => getComputedStyle(document.documentElement).colorScheme.includes("dark");
const isEmpty = (root: HTMLElement) => !(root.textContent ?? "").replace(/​/g, "").trim() && !root.querySelector("img, table, hr, li");
const imagesIn = (files: FileList | null | undefined) => Array.from(files ?? []).filter((f) => f.type.startsWith("image/"));

/** A seleção é exatamente esta imagem. */
function selects(range: Range, img: HTMLImageElement) {
  return range.startContainer === img.parentNode && range.endContainer === img.parentNode
    && range.startContainer.childNodes[range.startOffset] === img && range.endOffset === range.startOffset + 1;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

const TABLE_OPS: [cmd.TableOp, string, React.ReactNode][] = [
  ["rowAbove", "Inserir linha acima", <RowsPlusTop size={15} weight="bold" />],
  ["rowBelow", "Inserir linha abaixo", <RowsPlusBottom size={15} weight="bold" />],
  ["colLeft", "Inserir coluna à esquerda", <ColumnsPlusLeft size={15} weight="bold" />],
  ["colRight", "Inserir coluna à direita", <ColumnsPlusRight size={15} weight="bold" />],
];

export const RichEditor = forwardRef<RichEditorHandle, Props>(function RichEditor(
  { initialHtml, onChange, label, font, className, placeholder, imageMax = 1600, dropImages }, handle,
) {
  const rootRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const toolbar = useRef<ToolbarHandle>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const imgBarRef = useRef<HTMLDivElement>(null);
  const tableBarRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<History | null>(null);
  historyRef.current ??= new History();
  const history = historyRef.current;
  /** Última seleção dentro do texto: os painéis da barra tiram o foco, e o comando precisa voltar para ela. */
  const saved = useRef<Range | null>(null);
  const plainPaste = useRef(false);
  const innerDrag = useRef(false);
  const changed = useRef(onChange);
  changed.current = onChange;

  const [st, setSt] = useState<cmd.EditorState>(cmd.EMPTY_STATE);
  const [empty, setEmpty] = useState(!initialHtml.trim());
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [cell, setCell] = useState<HTMLTableCellElement | null>(null);
  const [dark, setDark] = useState(isDark);
  const [light, setLight] = useState(() => { try { return localStorage.getItem(LIGHT_KEY) === "1"; } catch { return false; } });

  // ---------- Estado e posição das barras flutuantes ----------

  /** Contorno da imagem e barras da imagem e da tabela: seguem o elemento enquanto o texto rola ou muda. */
  function place() {
    const area = areaRef.current;
    if (!area) return;
    const a = area.getBoundingClientRect();
    const box = boxRef.current, ibar = imgBarRef.current, tbar = tableBarRef.current;
    if (img && box && ibar) {
      const r = img.getBoundingClientRect();
      const out = r.bottom < a.top || r.top > a.bottom || !img.isConnected;
      box.style.visibility = ibar.style.visibility = out ? "hidden" : "";
      Object.assign(box.style, { left: `${r.left - a.left}px`, top: `${r.top - a.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      ibar.style.top = `${clamp(r.bottom - a.top + 8, 6, a.height - ibar.offsetHeight - 6)}px`;
      ibar.style.left = `${clamp(r.left - a.left, 6, Math.max(6, a.width - ibar.offsetWidth - 6))}px`;
    }
    const table = cell?.closest("table");
    if (table && tbar) {
      const t = table.getBoundingClientRect();
      const h = tbar.offsetHeight;
      tbar.style.visibility = t.bottom < a.top + 12 || t.top > a.bottom - 12 || !table.isConnected ? "hidden" : "";
      let top = t.top - a.top - h - 4;
      // Sem espaço acima (tabela no topo ou rolada): a barra vai para baixo da tabela, ou fica presa no topo.
      if (top < 4) top = t.bottom - a.top + 4 <= a.height - h - 4 ? t.bottom - a.top + 4 : 4;
      tbar.style.top = `${top}px`;
      tbar.style.left = `${clamp(t.right - a.left - tbar.offsetWidth, 6, Math.max(6, a.width - tbar.offsetWidth - 6))}px`;
    }
  }
  const placeRef = useRef(place);
  placeRef.current = place;
  useLayoutEffect(place);

  function refresh() {
    const root = rootRef.current;
    if (!root) return;
    const range = cmd.currentRange(root);
    if (!range) {
      // Seleção fora do texto (campo de um painel): só o desfazer/refazer pode ter mudado.
      setSt((prev) => (prev.canUndo === history.canUndo() && prev.canRedo === history.canRedo() ? prev : { ...prev, canUndo: history.canUndo(), canRedo: history.canRedo() }));
      return;
    }
    saved.current = range.cloneRange();
    const next = cmd.queryState(root, history.canUndo(), history.canRedo());
    setSt((prev) => (cmd.sameState(prev, next) ? prev : next));
    setCell(cmd.cellAt(root, range));
    setImg((cur) => (cur && root.contains(cur) && selects(range, cur) ? cur : null));
  }
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  function emit() {
    const root = rootRef.current;
    if (!root) return;
    setEmpty(isEmpty(root));
    changed.current(root.innerHTML, root);
  }

  /** Fecha uma alteração: entra no desfazer, avisa quem usa o editor e atualiza a barra. */
  function commit() {
    const root = rootRef.current;
    if (!root) return;
    history.record(root);
    emit();
    refresh();
    place();
  }

  /** Devolve o foco e a seleção ao texto, roda o comando e fecha a alteração. */
  function run(fn: (root: HTMLDivElement) => void) {
    const root = rootRef.current;
    if (!root) return;
    if (!cmd.currentRange(root)) {
      root.focus({ preventScroll: true });
      if (saved.current && root.contains(saved.current.commonAncestorContainer)) cmd.setRange(saved.current);
      else cmd.caretIn(root.firstElementChild ?? root);
    } else if (document.activeElement !== root) {
      root.focus({ preventScroll: true });
    }
    fn(root);
    commit();
  }

  function undo() {
    const root = rootRef.current;
    if (!root || !history.undo(root)) return;
    root.focus({ preventScroll: true });
    emit();
    refresh();
  }

  function redo() {
    const root = rootRef.current;
    if (!root || !history.redo(root)) return;
    root.focus({ preventScroll: true });
    emit();
    refresh();
  }

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.innerHTML = initialHtml.trim() ? initialHtml : "<div><br></div>";
    try { document.execCommand("defaultParagraphSeparator", false, "div"); } catch { /* navegador sem o comando: usa o padrão dele */ }
    history.reset(root);
    setEmpty(isEmpty(root));
    // Só na montagem: depois disso o conteúdo é do editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    const area = areaRef.current;
    if (!root || !area) return;
    const onSelection = () => refreshRef.current();
    // Desfazer/refazer pelo menu do sistema ou do navegador usam o histórico do editor, não o nativo.
    const onBeforeInput = (e: InputEvent) => {
      if (e.inputType !== "historyUndo" && e.inputType !== "historyRedo") return;
      e.preventDefault();
      if (e.inputType === "historyUndo") undoRef.current(); else redoRef.current();
    };
    const ro = new ResizeObserver(() => placeRef.current());
    ro.observe(area);
    const theme = new MutationObserver(() => setDark(isDark()));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    document.addEventListener("selectionchange", onSelection);
    root.addEventListener("beforeinput", onBeforeInput);
    return () => {
      ro.disconnect();
      theme.disconnect();
      document.removeEventListener("selectionchange", onSelection);
      root.removeEventListener("beforeinput", onBeforeInput);
    };
  }, []);
  const undoRef = useRef(undo);
  undoRef.current = undo;
  const redoRef = useRef(redo);
  redoRef.current = redo;

  useImperativeHandle(handle, () => ({
    root: () => rootRef.current,
    focus: (where = "start") => {
      const root = rootRef.current;
      if (!root) return;
      root.focus({ preventScroll: true });
      if (where === "end") cmd.caretIn(root, true);
      else { cmd.caretIn(root.firstElementChild ?? root); root.scrollTop = 0; }
      refresh();
    },
    insertHtml: (html) => run(() => cmd.exec("insertHTML", html)),
    mutate: (fn) => { const root = rootRef.current; if (root) { fn(root); commit(); } },
  }));

  // ---------- Imagem ----------

  async function addImages(files: File[]) {
    for (const file of files) {
      try {
        const image = await cmd.fileToInlineImage(file, imageMax);
        run((root) => cmd.insertImage(root, image));
      } catch (e) {
        toast(`Imagem não inserida (${file.name}): ${e instanceof Error ? e.message : e}`, "error");
      }
    }
  }

  function selectImage(target: HTMLImageElement) {
    const r = document.createRange();
    r.selectNode(target);
    cmd.setRange(r);
    setImg(target);
  }

  /** Largura útil do texto: o teto de uma imagem. */
  function contentWidth() {
    const root = rootRef.current;
    if (!root) return 600;
    const cs = getComputedStyle(root);
    return Math.max(120, root.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
  }

  function resizeFrom(e: React.PointerEvent<HTMLSpanElement>, sign: number) {
    if (!img) return;
    e.preventDefault();
    const handleEl = e.currentTarget;
    const startX = e.clientX, startW = img.getBoundingClientRect().width, max = contentWidth();
    handleEl.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => { cmd.sizeImage(img, clamp(startW + (m.clientX - startX) * sign, 24, max)); place(); };
    const up = () => {
      handleEl.removeEventListener("pointermove", move);
      handleEl.removeEventListener("pointerup", up);
      handleEl.removeEventListener("pointercancel", up);
      commit();
    };
    handleEl.addEventListener("pointermove", move);
    handleEl.addEventListener("pointerup", up);
    handleEl.addEventListener("pointercancel", up);
  }

  function imageWidth(width: number) {
    if (!img) return;
    cmd.sizeImage(img, clamp(width, 24, contentWidth()));
    commit();
  }

  function removeImage() {
    if (!img) return;
    const target = img;
    setImg(null);
    run(() => {
      const r = document.createRange();
      r.setStartBefore(target);
      r.collapse(true);
      target.remove();
      cmd.setRange(r);
    });
  }

  // ---------- Teclado, colar e soltar ----------

  function stepSize(dir: 1 | -1) {
    const cur = st.size ?? font.size;
    const next = dir > 0 ? SIZES.find((s) => s > cur) : [...SIZES].reverse().find((s) => s < cur);
    if (next) run((root) => cmd.setFontSize(root, next));
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const root = e.currentTarget;
    const k = e.key.toLowerCase();
    if ((mac ? e.metaKey : e.ctrlKey) && !e.altKey) {
      const plain: Record<string, () => void> = {
        z: undo, y: redo,
        b: () => run(() => cmd.exec("bold")), i: () => run(() => cmd.exec("italic")), u: () => run(() => cmd.exec("underline")),
        k: () => toolbar.current?.openLink(),
        l: () => run(() => cmd.exec("justifyLeft")), e: () => run(() => cmd.exec("justifyCenter")),
        r: () => run(() => cmd.exec("justifyRight")), j: () => run(() => cmd.exec("justifyFull")),
      };
      const shifted: Record<string, () => void> = { z: redo, ">": () => stepSize(1), ".": () => stepSize(1), "<": () => stepSize(-1), ",": () => stepSize(-1) };
      const action = (e.shiftKey ? shifted : plain)[k];
      if (action) {
        e.preventDefault();
        e.stopPropagation();
        action();
      } else if (e.shiftKey && k === "v") {
        // Colar sem formatação: o evento de colar vem em seguida e lê só o texto.
        plainPaste.current = true;
        setTimeout(() => { plainPaste.current = false; }, 600);
      }
      return;
    }
    if (e.key === "Tab" && !e.altKey) {
      const at = cmd.currentRange(root)?.startContainer ?? null;
      if (cmd.closestIn(root, at, "td, th")) {
        e.preventDefault();
        run((r) => cmd.tabInTable(r, e.shiftKey));
      } else if (cmd.closestIn(root, at, "li")) {
        e.preventDefault();
        run(() => cmd.exec(e.shiftKey ? "outdent" : "indent"));
      }
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      if (cmd.autolink(root)) history.record(root);
      history.seal();
    }
  }

  function onInput(e: React.FormEvent<HTMLDivElement>) {
    const root = e.currentTarget;
    const native = e.nativeEvent as InputEvent;
    const type = native.inputType ?? "";
    const space = type === "insertText" && SPACE.test(native.data ?? "");
    // Apagou tudo: sem um bloco, a primeira linha ficaria solta, fora do padrão das outras.
    if (!root.firstChild || (root.childNodes.length === 1 && root.firstChild.nodeName === "BR")) {
      root.innerHTML = "<div><br></div>";
      cmd.caretIn(root.firstElementChild!);
    }
    if (space) cmd.autolink(root, 1);
    cmd.stripAuto(root);
    const typing = type === "insertText" || type === "insertCompositionText" || type.startsWith("deleteContent");
    history.record(root, typing, space);
    emit();
    refresh();
    place();
  }

  function onPaste(e: React.ClipboardEvent<HTMLDivElement>) {
    e.preventDefault();
    const data = e.clipboardData;
    const html = data.getData("text/html");
    const text = data.getData("text/plain");
    const images = imagesIn(data.files);
    const plain = plainPaste.current;
    plainPaste.current = false;
    if (!plain && html) {
      const clean = sanitizeHtml(html, true);
      const probe = document.createElement("div");
      probe.innerHTML = clean;
      // Captura de tela copiada chega como HTML com uma imagem remota ou vazia: aí vale o arquivo.
      if (!isEmpty(probe)) return run(() => cmd.exec("insertHTML", clean));
    }
    if (!plain && images.length) return void addImages(images);
    if (!text) return;
    if (!plain && URL_ONLY.test(text.trim())) {
      const url = text.trim();
      const range = cmd.currentRange(e.currentTarget);
      // Endereço colado sobre um texto selecionado vira o link desse texto.
      return run(() => (range && !range.collapsed ? cmd.exec("createLink", url) : cmd.exec("insertHTML", `<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`)));
    }
    run(() => cmd.exec("insertText", text));
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    // Arrasto de dentro do próprio texto: o navegador move o trecho (já limpo) e o `input` registra.
    if (innerDrag.current) return;
    const data = e.dataTransfer;
    const images = imagesIn(data.files);
    if (data.files.length) {
      if (!dropImages || !images.length) return;
      e.preventDefault();
      e.stopPropagation();
      caretAt(e.clientX, e.clientY);
      return void addImages(images);
    }
    const html = data.getData("text/html");
    const text = data.getData("text/plain");
    if (!html && !text) return;
    e.preventDefault();
    caretAt(e.clientX, e.clientY);
    const clean = html ? sanitizeHtml(html, true) : "";
    run(() => (clean ? cmd.exec("insertHTML", clean) : cmd.exec("insertText", text)));
  }

  function caretAt(x: number, y: number) {
    const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
    const pos = doc.caretPositionFromPoint?.(x, y);
    const range = pos ? document.createRange() : document.caretRangeFromPoint?.(x, y) ?? null;
    if (pos && range) { range.setStart(pos.offsetNode, pos.offset); range.collapse(true); }
    if (range && rootRef.current?.contains(range.startContainer)) cmd.setRange(range);
  }

  // ---------- Ações da barra ----------

  const act: ToolbarActions = {
    exec: (c) => run(() => cmd.exec(c)),
    undo, redo,
    fontFamily: (family) => run(() => cmd.setFontFamily(family)),
    fontSize: (pt) => run((root) => cmd.setFontSize(root, pt)),
    textColor: (color) => run((root) => cmd.setTextColor(root, color)),
    highlight: (color) => run((root) => cmd.setHighlight(root, color)),
    block: (block) => run((root) => cmd.setBlock(root, block)),
    quote: () => run(cmd.toggleQuote),
    clear: () => run(cmd.clearFormat),
    rule: () => run(cmd.insertRule),
    table: (rows, cols) => run((root) => cmd.insertTable(root, rows, cols)),
    pickImage: () => fileRef.current?.click(),
    linkInfo: () => {
      const root = rootRef.current;
      const range = (root && cmd.currentRange(root)) ?? saved.current;
      const a = root ? cmd.linkAt(root, range) : null;
      return a ? { url: a.getAttribute("href") ?? "", text: a.textContent ?? "", existing: true } : { url: "", text: range?.toString() ?? "", existing: false };
    },
    applyLink: (input, text) => {
      const url = cmd.normalizeUrl(input);
      if (!url) return "Use um endereço http, https, mailto ou tel.";
      run((root) => cmd.applyLink(root, url, text.trim()));
      return null;
    },
    removeLink: () => run(cmd.removeLink),
  };

  function toggleLight() {
    setLight((on) => {
      try { localStorage.setItem(LIGHT_KEY, on ? "0" : "1"); } catch { /* sem armazenamento: vale só nesta sessão */ }
      return !on;
    });
  }

  const sizes: [string, () => number][] = [
    ["Pequena", () => contentWidth() / 3], ["Média", () => contentWidth() * 0.6], ["Grande", contentWidth], ["Original", () => img?.naturalWidth ?? contentWidth()],
  ];

  return (
    <div className={`rich-editor ${className ?? ""}`}>
      {/* Antes do primeiro clique no texto não há seleção para ler: a barra mostra a fonte padrão, que é a do texto. */}
      <Toolbar ref={toolbar} state={st.font ? st : { ...st, font: firstFamily(font.family), size: font.size }} act={act} light={dark ? light : null} onLight={toggleLight} />
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden
        onChange={(e) => { const files = imagesIn(e.target.files); e.target.value = ""; void addImages(files); }} />
      <div ref={areaRef} className="rich-area" data-theme={dark && light ? "light" : undefined}>
        <div ref={rootRef} className="rich rich-body" contentEditable suppressContentEditableWarning spellCheck role="textbox" aria-multiline="true"
          aria-label={label} data-placeholder={placeholder} data-empty={empty || undefined}
          style={{ fontFamily: font.family, fontSize: `${font.size}pt` }}
          onInput={onInput} onPaste={onPaste} onKeyDown={onKeyDown} onDrop={onDrop} onScroll={place}
          onDragStart={() => { innerDrag.current = true; }} onDragEnd={() => { innerDrag.current = false; }}
          onDragOver={(e) => { if (dropImages && Array.from(e.dataTransfer.types).includes("Files")) { e.preventDefault(); e.stopPropagation(); } }}
          onClick={(e) => { if (e.target instanceof HTMLImageElement) selectImage(e.target); }}
          onBlur={(e) => {
            // Foco saiu do editor de verdade (não para a barra nem para um painel dela): as barras flutuantes somem.
            const to = e.relatedTarget as Element | null;
            if (to && !to.closest(".rich-editor, .pop")) { setImg(null); setCell(null); }
          }} />
        {img && (
          <>
            <div ref={boxRef} className="img-box" aria-hidden>
              {([["nw", -1], ["ne", 1], ["sw", -1], ["se", 1]] as const).map(([corner, sign]) => (
                <span key={corner} className="img-handle" data-corner={corner} onPointerDown={(e) => resizeFrom(e, sign)} />
              ))}
            </div>
            <div ref={imgBarRef} className="float-bar" role="toolbar" aria-label="Imagem" onMouseDown={(e) => e.preventDefault()}>
              {sizes.map(([name, width]) => (
                <button key={name} type="button" className="float-text" onClick={() => imageWidth(width())}>{name}</button>
              ))}
              <span className="float-sep" aria-hidden />
              <button type="button" className="tb-btn" aria-label="Remover imagem" title="Remover imagem" onClick={removeImage}>
                <Trash size={15} weight="bold" />
              </button>
            </div>
          </>
        )}
        {cell && (
          <div ref={tableBarRef} className="float-bar" role="toolbar" aria-label="Tabela" onMouseDown={(e) => e.preventDefault()}>
            {TABLE_OPS.map(([op, name, icon]) => (
              <button key={op} type="button" className="tb-btn" aria-label={name} title={name} onClick={() => run((root) => cmd.tableOp(root, op))}>{icon}</button>
            ))}
            <span className="float-sep" aria-hidden />
            <button type="button" className="float-text" onClick={() => run((root) => cmd.tableOp(root, "delRow"))}>Excluir linha</button>
            <button type="button" className="float-text" onClick={() => run((root) => cmd.tableOp(root, "delCol"))}>Excluir coluna</button>
            <button type="button" className="tb-btn" aria-label="Excluir tabela" title="Excluir tabela" onClick={() => run((root) => cmd.tableOp(root, "delTable"))}>
              <Trash size={15} weight="bold" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
});
