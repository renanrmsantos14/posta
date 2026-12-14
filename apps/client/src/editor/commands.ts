// Comandos do editor sobre o `contentEditable`: o que o navegador já faz bem vai por `execCommand`; tamanho de fonte em
// pontos, tabela, imagem e link são montados no DOM. Quem chama cuida do histórico (RichEditor.run).
import { firstFamily } from "./fonts";

export type Align = "left" | "center" | "right" | "justify";
export type Block = "div" | "h1" | "h2" | "h3" | "pre" | "blockquote";

/** O que a barra mostra sobre a seleção. */
export interface EditorState {
  bold: boolean; italic: boolean; underline: boolean; strike: boolean; sub: boolean; sup: boolean;
  ul: boolean; ol: boolean;
  align: Align;
  block: Block;
  /** Primeiro nome da família em uso. */
  font: string;
  /** Tamanho em pontos; null quando a seleção mistura tamanhos que não dá para ler. */
  size: number | null;
  inLink: boolean;
  inTable: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export const EMPTY_STATE: EditorState = {
  bold: false, italic: false, underline: false, strike: false, sub: false, sup: false, ul: false, ol: false,
  align: "left", block: "div", font: "", size: null, inLink: false, inTable: false, canUndo: false, canRedo: false,
};

/** Seleção atual, se estiver dentro do editor. */
export function currentRange(root: HTMLElement): Range | null {
  const sel = window.getSelection();
  if (!sel?.rangeCount) return null;
  const r = sel.getRangeAt(0);
  return root.contains(r.commonAncestorContainer) ? r : null;
}

export function setRange(r: Range) {
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
}

/** Cursor no começo ou no fim de um nó. */
export function caretIn(node: Node, atEnd = false) {
  const r = document.createRange();
  r.selectNodeContents(node);
  r.collapse(!atEnd);
  setRange(r);
}

const elementOf = (n: Node | null): Element | null => (n instanceof Element ? n : n?.parentElement ?? null);

/** Ancestral mais próximo que casa com o seletor, sem sair do editor. */
export function closestIn<T extends Element>(root: HTMLElement, node: Node | null, selector: string): T | null {
  const hit = elementOf(node)?.closest<T>(selector) ?? null;
  return hit && (hit as Element) !== root && root.contains(hit) ? hit : null;
}

/** `css` liga o estilo inline (cor, fonte); desligado, o navegador usa as tags que todo leitor de e-mail entende (`<b>`, `<i>`). */
export function exec(cmd: string, value?: string, css = false): boolean {
  document.execCommand("styleWithCSS", false, String(css));
  return document.execCommand(cmd, false, value);
}

const state = (cmd: string) => { try { return document.queryCommandState(cmd); } catch { return false; } };

export function queryState(root: HTMLElement, canUndo: boolean, canRedo: boolean): EditorState {
  const range = currentRange(root);
  const el = elementOf(range?.startContainer ?? null) ?? root;
  const cs = getComputedStyle(el);
  const ta = cs.textAlign;
  const align: Align = ta === "center" ? "center" : ta === "right" || ta === "end" ? "right" : ta === "justify" ? "justify" : "left";
  const blockEl = closestIn(root, el, "h1,h2,h3,pre,blockquote:not([style])");
  const px = parseFloat(cs.fontSize);
  return {
    bold: state("bold"), italic: state("italic"), underline: state("underline"), strike: state("strikeThrough"),
    sub: state("subscript"), sup: state("superscript"), ul: state("insertUnorderedList"), ol: state("insertOrderedList"),
    align,
    block: (blockEl?.tagName.toLowerCase() as Block | undefined) ?? "div",
    font: firstFamily(cs.fontFamily),
    size: Number.isFinite(px) ? Math.round(px * 0.75 * 2) / 2 : null,
    inLink: !!closestIn(root, el, "a[href]"),
    inTable: !!closestIn(root, el, "td,th"),
    canUndo, canRedo,
  };
}

export const sameState = (a: EditorState, b: EditorState) => (Object.keys(a) as (keyof EditorState)[]).every((k) => a[k] === b[k]);

// ---------- Fonte, cor e bloco ----------

/** Tamanho em pontos. O `execCommand` só conhece 1 a 7: marca com 7 e troca a marca pelo tamanho pedido. */
export function setFontSize(root: HTMLElement, pt: number) {
  const range = currentRange(root);
  if (!range) return;
  if (range.collapsed) {
    // Sem seleção não há o que marcar: um trecho vazio com o tamanho segura o cursor para o que vier a ser digitado.
    const span = document.createElement("span");
    span.style.fontSize = `${pt}pt`;
    span.textContent = "​";
    range.insertNode(span);
    const r = document.createRange();
    r.setStart(span.firstChild!, 1);
    r.collapse(true);
    setRange(r);
    return;
  }
  exec("fontSize", "7");
  const spans: HTMLElement[] = [];
  root.querySelectorAll('font[size="7"]').forEach((font) => {
    const span = document.createElement("span");
    span.style.fontSize = `${pt}pt`;
    const face = font.getAttribute("face");
    if (face) span.style.fontFamily = face;
    const color = font.getAttribute("color");
    if (color) span.style.color = color;
    while (font.firstChild) span.appendChild(font.firstChild);
    // Tamanhos antigos dentro do trecho perderiam para o novo só na aparência; saem de vez.
    span.querySelectorAll<HTMLElement>("[style]").forEach((d) => {
      d.style.fontSize = "";
      if (!d.getAttribute("style")) d.removeAttribute("style");
    });
    span.querySelectorAll("font[size]").forEach((f) => f.removeAttribute("size"));
    font.replaceWith(span);
    spans.push(span);
  });
  if (spans.length) {
    const r = document.createRange();
    r.setStartBefore(spans[0]);
    r.setEndAfter(spans[spans.length - 1]);
    setRange(r);
  }
}

export const setFontFamily = (family: string) => exec("fontName", family, true);
// Cor "automática": o navegador não tem comando para tirar a cor. Aplica-se uma cor marcadora, que parte os trechos
// coloridos no ponto certo, e a marca é removida em seguida.
const AUTO = "rgb(1, 2, 3)";

/** `null` volta ao automático (a cor de quem lê). */
export function setTextColor(root: HTMLElement, color: string | null) {
  exec("foreColor", color ?? AUTO, true);
  if (!color) stripAuto(root);
}

export function setHighlight(root: HTMLElement, color: string | null) {
  if (!exec("hiliteColor", color ?? AUTO, true)) exec("backColor", color ?? AUTO, true);
  if (!color) stripAuto(root);
}

/** Tira a cor marcadora. Também roda a cada digitação: com o cursor parado, a marca só aparece no próximo caractere. */
export function stripAuto(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('[style*="rgb(1, 2, 3)"]').forEach((el) => {
    if (el.style.backgroundColor === AUTO) el.style.backgroundColor = "";
    if (el.style.color === AUTO) {
      el.style.color = "";
      // Ainda dentro de um trecho colorido: `initial` devolve a cor padrão de quem lê.
      if (getComputedStyle(el).color !== getComputedStyle(root).color) el.style.color = "initial";
    }
    if (!el.getAttribute("style")) el.removeAttribute("style");
  });
}

export function setBlock(root: HTMLElement, block: Block) {
  // Sair da citação: o navegador não desfaz `blockquote` com `formatBlock`.
  if (block === "div" && closestIn(root, currentRange(root)?.startContainer ?? null, "blockquote")) exec("outdent");
  exec("formatBlock", block);
}

export function toggleQuote(root: HTMLElement) {
  const inQuote = !!closestIn(root, currentRange(root)?.startContainer ?? null, "blockquote:not([style])");
  if (inQuote) exec("outdent");
  else exec("formatBlock", "blockquote");
}

export function clearFormat(root: HTMLElement) {
  exec("removeFormat");
  exec("unlink");
  if (closestIn(root, currentRange(root)?.startContainer ?? null, "h1,h2,h3,h4,h5,h6,pre")) exec("formatBlock", "div");
}

export function insertRule() {
  exec("insertHTML", '<hr style="border:0;border-top:1px solid #c8c8c8;margin:12px 0"><div><br></div>');
}

// ---------- Link ----------

export const linkAt = (root: HTMLElement, range: Range | null) => closestIn<HTMLAnchorElement>(root, range?.startContainer ?? null, "a[href]");

/** Completa o que faltar no endereço; devolve null quando o esquema não é aceito. */
export function normalizeUrl(input: string): string | null {
  let url = input.trim();
  if (!url) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = url.includes("@") && !url.includes("/") ? `mailto:${url}` : `https://${url}`;
  return /^(https?:|mailto:|tel:)/i.test(url) ? url : null;
}

/** Cria ou atualiza o link da seleção. `text` vazio usa o texto selecionado (ou o próprio endereço). */
export function applyLink(root: HTMLElement, url: string, text: string) {
  const range = currentRange(root);
  if (!range) return;
  const existing = linkAt(root, range);
  if (existing) {
    existing.setAttribute("href", url);
    if (text && text !== existing.textContent) existing.textContent = text;
    caretIn(existing, true);
    return;
  }
  const selected = range.toString();
  if (!range.collapsed && (!text || text === selected)) {
    exec("createLink", url);
    return;
  }
  // Pelo DOM, e não por `insertHTML`: o navegador "preserva" o estilo de origem do trecho colado e o link sairia com a
  // fonte padrão no meio de um texto maior ou de outra família.
  const a = document.createElement("a");
  a.setAttribute("href", url);
  a.textContent = text || selected || url.replace(/^mailto:/i, "");
  range.deleteContents();
  range.insertNode(a);
  const after = document.createRange();
  after.setStartAfter(a);
  after.collapse(true);
  setRange(after);
}

export function removeLink(root: HTMLElement) {
  const a = linkAt(root, currentRange(root));
  if (!a) return;
  const r = document.createRange();
  r.selectNodeContents(a);
  setRange(r);
  exec("unlink");
  window.getSelection()?.collapseToEnd();
}

const URL_TAIL = /(?:https?:\/\/|www\.)[^\s<>"]+$/i;

/**
 * Endereço recém-digitado vira link. `trailing` é quantos caracteres já entraram depois dele (1 quando o espaço que
 * dispara a troca já está no texto). Devolve true se criou.
 */
export function autolink(root: HTMLElement, trailing = 0): boolean {
  const range = currentRange(root);
  const node = range?.startContainer;
  if (!range?.collapsed || node?.nodeType !== Node.TEXT_NODE || closestIn(root, node, "a")) return false;
  const end = range.startOffset - trailing;
  if (end < 5) return false;
  const before = (node.textContent ?? "").slice(0, end);
  const raw = before.match(URL_TAIL)?.[0].replace(/[.,;:!?)\]]+$/, "");
  if (!raw || raw.length < 5) return false;
  const start = before.lastIndexOf(raw);
  const url = normalizeUrl(raw);
  if (!url) return false;
  // Lido antes de mexer no DOM: a seleção acompanha a divisão do texto e o deslocamento muda.
  const tail = range.startOffset - start - raw.length;
  const word = document.createRange();
  word.setStart(node, start);
  word.setEnd(node, start + raw.length);
  const a = document.createElement("a");
  a.setAttribute("href", url);
  word.surroundContents(a);
  // O cursor volta para onde estava: depois do link e do que ficou fora dele (pontuação, o espaço).
  const rest = a.nextSibling;
  const r = document.createRange();
  if (rest?.nodeType === Node.TEXT_NODE) r.setStart(rest, Math.min(tail, (rest.textContent ?? "").length));
  else r.setStartAfter(a);
  r.collapse(true);
  setRange(r);
  return true;
}

// ---------- Tabela ----------

const CELL_STYLE = "border:1px solid #c8c8c8;padding:4px 8px;vertical-align:top";
const BLOCKS = "div,p,h1,h2,h3,h4,h5,h6,pre,li,td,th,blockquote";

function emptyLine(): HTMLDivElement {
  const div = document.createElement("div");
  div.appendChild(document.createElement("br"));
  return div;
}

/** Põe um bloco (tabela, imagem solta) no ponto do cursor: depois da linha atual, ou no lugar dela se estiver vazia. */
function insertBlock(root: HTMLElement, node: HTMLElement) {
  const range = currentRange(root);
  const block = closestIn<HTMLElement>(root, range?.startContainer ?? null, BLOCKS);
  if (!range || !block) {
    if (range) { range.deleteContents(); range.insertNode(node); } else root.appendChild(node);
  } else if (block.matches("li,td,th,blockquote")) {
    range.deleteContents();
    range.insertNode(node);
  } else if (!block.textContent?.trim() && !block.querySelector("img,table,hr")) {
    block.replaceWith(node);
  } else {
    block.after(node);
  }
  // Sempre sobra uma linha depois, para o cursor conseguir sair do bloco.
  if (!node.nextSibling) node.after(emptyLine());
}

export function insertTable(root: HTMLElement, rows: number, cols: number) {
  const table = document.createElement("table");
  table.setAttribute("cellspacing", "0");
  table.setAttribute("cellpadding", "0");
  table.setAttribute("style", "border-collapse:collapse;width:100%;table-layout:fixed");
  const body = table.appendChild(document.createElement("tbody"));
  for (let r = 0; r < rows; r++) {
    const tr = body.appendChild(document.createElement("tr"));
    for (let c = 0; c < cols; c++) {
      const td = tr.appendChild(document.createElement("td"));
      td.setAttribute("style", CELL_STYLE);
      td.appendChild(document.createElement("br"));
    }
  }
  insertBlock(root, table);
  caretIn(table.rows[0].cells[0]);
}

export type TableOp = "rowAbove" | "rowBelow" | "colLeft" | "colRight" | "delRow" | "delCol" | "delTable";

export const cellAt = (root: HTMLElement, range: Range | null) => closestIn<HTMLTableCellElement>(root, range?.startContainer ?? null, "td,th");

function blankLike(cell: HTMLTableCellElement): HTMLTableCellElement {
  const copy = cell.cloneNode(false) as HTMLTableCellElement;
  copy.removeAttribute("rowspan");
  copy.appendChild(document.createElement("br"));
  return copy;
}

function removeTable(table: HTMLTableElement) {
  const next = table.nextElementSibling ?? table.previousElementSibling;
  if (next) { table.remove(); caretIn(next); return; }
  const line = emptyLine();
  table.replaceWith(line);
  caretIn(line);
}

export function tableOp(root: HTMLElement, op: TableOp) {
  const cell = cellAt(root, currentRange(root));
  const row = cell?.parentElement as HTMLTableRowElement | null;
  const table = cell?.closest("table");
  if (!cell || !row || !table) return;
  const col = cell.cellIndex;
  const rows = Array.from(table.rows);
  const at = (r: HTMLTableRowElement) => r.cells[Math.min(col, r.cells.length - 1)];
  switch (op) {
    case "rowAbove":
    case "rowBelow": {
      const tr = row.cloneNode(false) as HTMLTableRowElement;
      for (const c of Array.from(row.cells)) tr.appendChild(blankLike(c));
      if (op === "rowAbove") row.before(tr); else row.after(tr);
      caretIn(at(tr));
      break;
    }
    case "colLeft":
    case "colRight": {
      for (const r of rows) {
        const ref = at(r);
        if (!ref) continue;
        if (op === "colLeft") ref.before(blankLike(ref)); else ref.after(blankLike(ref));
      }
      caretIn(row.cells[op === "colLeft" ? col : col + 1]);
      break;
    }
    case "delRow": {
      if (rows.length <= 1) return removeTable(table);
      const near = rows[rows.indexOf(row) + 1] ?? rows[rows.indexOf(row) - 1];
      row.remove();
      caretIn(at(near));
      break;
    }
    case "delCol": {
      if (row.cells.length <= 1) return removeTable(table);
      for (const r of rows) r.cells[col]?.remove();
      caretIn(at(row));
      break;
    }
    case "delTable":
      removeTable(table);
  }
}

/** Tab dentro da tabela: próxima célula (ou a anterior); no fim, cria uma linha. Devolve false fora de tabela. */
export function tabInTable(root: HTMLElement, back: boolean): boolean {
  const cell = cellAt(root, currentRange(root));
  const table = cell?.closest("table");
  if (!cell || !table) return false;
  const cells = Array.from(table.rows).flatMap((r) => Array.from(r.cells));
  const next = cells[cells.indexOf(cell) + (back ? -1 : 1)];
  if (next) {
    const r = document.createRange();
    r.selectNodeContents(next);
    setRange(r);
  } else if (!back) {
    caretIn(cells[cells.length - 1]);
    tableOp(root, "rowBelow");
    const row = table.rows[table.rows.length - 1];
    caretIn(row.cells[0]);
  }
  return true;
}

// ---------- Imagem ----------

export interface InlineImage { src: string; width: number; height: number; name: string }

const GIF_MAX = 3 * 1024 * 1024;

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("imagem ilegível"));
    img.src = url;
  });
}

/**
 * Arquivo de imagem pronto para embutir: PNG, JPEG, WebP e GIF. Foto maior que `maxDim` é reduzida (a mensagem não
 * precisa carregar 12 megapixels); GIF vai como está, para não perder a animação.
 */
export async function fileToInlineImage(file: File, maxDim: number): Promise<InlineImage> {
  if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) throw new Error("use PNG, JPEG, GIF ou WebP");
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const { naturalWidth: w, naturalHeight: h } = img;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    if (file.type === "image/gif") {
      if (file.size > GIF_MAX) throw new Error("GIF acima de 3 MB");
      return { src: await readDataUrl(file), width: w, height: h, name: file.name };
    }
    if (scale === 1 && file.size <= 400 * 1024) return { src: await readDataUrl(file), width: w, height: h, name: file.name };
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    // PNG continua PNG (logo com transparência); foto vira JPEG.
    const type = file.type === "image/png" ? "image/png" : "image/jpeg";
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, type, 0.9));
    if (!blob) throw new Error("não consegui converter a imagem");
    return { src: await readDataUrl(blob), width: canvas.width, height: canvas.height, name: file.name };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Largura máxima em que a imagem entra no corpo; a alça de redimensionar muda depois. */
const SHOWN_MAX = 560;

export function insertImage(root: HTMLElement, image: InlineImage) {
  const shown = Math.min(image.width, SHOWN_MAX, Math.max(120, root.clientWidth - 48));
  const img = document.createElement("img");
  img.setAttribute("src", image.src);
  img.setAttribute("alt", image.name.replace(/\.[a-z0-9]+$/i, ""));
  sizeImage(img, shown, image.width, image.height);
  const range = currentRange(root);
  if (range) {
    range.deleteContents();
    range.insertNode(img);
  } else {
    const line = document.createElement("div");
    line.appendChild(img);
    root.appendChild(line);
  }
  const r = document.createRange();
  r.setStartAfter(img);
  r.collapse(true);
  setRange(r);
}

/** Largura e altura vão nos atributos (o Outlook ignora tamanho por CSS); `height:auto` mantém a proporção no editor. */
export function sizeImage(img: HTMLImageElement, width: number, naturalW = img.naturalWidth, naturalH = img.naturalHeight) {
  const w = Math.max(16, Math.round(width));
  img.setAttribute("width", String(w));
  if (naturalW > 0) img.setAttribute("height", String(Math.max(1, Math.round((w * naturalH) / naturalW))));
  img.style.maxWidth = "100%";
  img.style.height = "auto";
}
