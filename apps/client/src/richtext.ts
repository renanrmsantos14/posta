// Texto formatado do Composer e das assinaturas: limpeza do HTML colado, citado ou digitado como código,
// a versão em texto simples e o HTML de saída. O editor roda na janela do app (não num iframe), então a limpeza
// é uma lista de permissões: o que não está nela não entra.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export { esc as escapeHtml };

/** Texto simples em HTML: uma linha por bloco (a linha vazia vira `<br>`, como o editor faz ao dar Enter). */
export function textToHtml(text: string): string {
  return text.split("\n").map((l) => `<div>${l === "" ? "<br>" : esc(l)}</div>`).join("");
}

/** Espaço de largura zero: o editor o usa para segurar o estilo do cursor; nunca sai na mensagem. */
const ZERO_WIDTH = /​/g;

/** Classes que o app reconhece no corpo: a assinatura e a mensagem original citada. */
export const SIGNATURE_CLASS = "posta-signature";
export const QUOTE_CLASS = "posta-quote";
/** Invólucro da fonte padrão, posto no envio e desfeito ao voltar para o editor. */
const BODY_CLASS = "posta-body";
const CLASSES = new Set([SIGNATURE_CLASS, QUOTE_CLASS]);

// Estrutura, ênfase, tabela e imagem embutida. O resto perde a marcação (o texto fica) ou some com o conteúdo.
const KEEP = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL", "SUB", "SUP", "BR", "P", "DIV", "SPAN", "FONT", "UL", "OL", "LI", "A",
  "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6", "PRE", "CODE", "HR", "IMG", "CENTER",
  "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH", "CAPTION", "COLGROUP", "COL"]);
const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "FRAME", "OBJECT", "EMBED", "FORM", "NOSCRIPT", "TEMPLATE", "HEAD", "TITLE",
  "META", "LINK", "BASE", "SVG", "MATH", "VIDEO", "AUDIO", "CANVAS", "INPUT", "BUTTON", "TEXTAREA", "SELECT", "PICTURE", "SOURCE"]);
const SAFE_HREF = /^(https?:|mailto:|tel:)/i;
/** Só imagem embutida e de formato sem código (SVG fica de fora). Imagem remota não entra: responder não dispara rastreador. */
const SAFE_IMG = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

const NUM = /^\d{1,4}%?$/;
const SPAN = /^\d{1,2}$/;
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\([\d\s.,%]+\))$/i;
/** Lista de nomes de fonte, sem nada que feche a declaração. */
const FACE = /^[\w\s,'"-]{1,120}$/;
const ALIGN = /^(left|center|right|justify)$/i;
const VALIGN = /^(top|middle|bottom|baseline)$/i;
const TEXT = /^[^<>]{0,300}$/;
const CELL = { colspan: SPAN, rowspan: SPAN, width: NUM, height: NUM, valign: VALIGN, bgcolor: COLOR };
const ATTRS: Record<string, Record<string, RegExp>> = {
  "*": { align: ALIGN, dir: /^(ltr|rtl)$/i },
  A: { title: TEXT },
  IMG: { alt: TEXT, title: TEXT, width: NUM, height: NUM },
  TABLE: { border: NUM, cellpadding: NUM, cellspacing: NUM, width: NUM, bgcolor: COLOR },
  TD: CELL,
  TH: CELL,
  TR: { valign: VALIGN, bgcolor: COLOR },
  COL: { span: SPAN, width: NUM },
  FONT: { color: COLOR, face: FACE, size: /^[+-]?[1-7]$/ },
  OL: { start: /^\d{1,4}$/, type: /^[1aAiI]$/ },
  UL: { type: /^(disc|circle|square)$/i },
};

// Estilo inline: só o que formata texto, caixa e tabela. Nada que posicione, carregue recurso ou saia do fluxo.
const STYLE_OK = new Set(["color", "background-color", "background", "font", "font-family", "font-size", "font-weight", "font-style", "font-variant",
  "text-decoration", "text-decoration-line", "text-decoration-color", "text-decoration-style", "text-align", "text-indent", "text-transform",
  "vertical-align", "line-height", "letter-spacing", "white-space", "word-break", "display", "list-style", "list-style-type",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left", "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border", "border-top", "border-right", "border-bottom", "border-left", "border-color", "border-style", "border-width", "border-radius",
  "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "border-top-style", "border-right-style",
  "border-bottom-style", "border-left-style", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "border-collapse", "border-spacing", "table-layout", "width", "height", "max-width", "min-width", "max-height", "min-height"]);
/** Qualquer um destes no valor derruba a declaração: recurso externo, escape, comentário, variável do app ou marcação. */
const BAD_VALUE = /url\s*\(|image\s*\(|image-set|expression|javascript:|@|[\\<>{}]|\/\*|var\s*\(|env\s*\(|attr\s*\(/i;
const DISPLAY_OK = /^(inline|block|inline-block|table|table-row|table-cell|list-item)$/i;

/** Separa as declarações em `;`, sem cortar dentro de aspas ou parênteses. */
function declarations(style: string): string[] {
  const out: string[] = [];
  let cur = "", quote = "", depth = 0;
  for (const ch of style) {
    if (quote) { if (ch === quote) quote = ""; }
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === ";" && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  // Aspas ou parênteses abertos: a última declaração está quebrada e não entra.
  if (!quote && depth === 0) out.push(cur);
  return out;
}

/** Atributo `style` só com as propriedades e valores permitidos (função pura; testada em richtext.test.mjs). */
export function cleanStyle(style: string): string {
  const out: string[] = [];
  for (const decl of declarations(style)) {
    const i = decl.indexOf(":");
    if (i < 1) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const value = decl.slice(i + 1).trim().replace(/\s*!\s*important\s*$/i, "");
    if (!STYLE_OK.has(prop) || !value || value.length > 200 || BAD_VALUE.test(value)) continue;
    if (prop === "display" && !DISPLAY_OK.test(value)) continue;
    // Margem e recuo negativos tirariam o conteúdo da área do editor.
    if ((prop.startsWith("margin") || prop === "text-indent") && /(^|\s)-/.test(value)) continue;
    if (prop === "background" && !COLOR.test(value)) continue;
    out.push(`${prop}:${value}`);
  }
  return out.join(";");
}

function copyAttrs(el: Element, copy: Element, marks: boolean) {
  const tag = el.tagName.toUpperCase();
  for (const table of [ATTRS["*"], ATTRS[tag]]) {
    for (const name in table) {
      const v = el.getAttribute(name)?.trim();
      if (v && table[name].test(v)) copy.setAttribute(name, v);
    }
  }
  const style = cleanStyle(el.getAttribute("style") ?? "");
  if (style) copy.setAttribute("style", style);
  if (marks && tag === "DIV") {
    const cls = Array.from(el.classList).find((c) => CLASSES.has(c));
    if (cls) copy.setAttribute("class", cls);
  }
}

function clean(src: Node, into: Node, doc: Document, marks: boolean) {
  for (const n of Array.from(src.childNodes)) {
    if (n.nodeType === Node.TEXT_NODE) {
      into.appendChild(doc.createTextNode(n.textContent ?? ""));
    } else if (n.nodeType === Node.ELEMENT_NODE) {
      const el = n as Element;
      const tag = el.tagName.toUpperCase();
      if (DROP.has(tag)) continue;
      if (!KEEP.has(tag) || (tag === "DIV" && el.classList.contains(BODY_CLASS))) {
        clean(el, into, doc, marks);
        continue;
      }
      if (tag === "IMG") {
        const src = el.getAttribute("src")?.trim() ?? "";
        if (!SAFE_IMG.test(src)) continue;
        const img = doc.createElement("img");
        img.setAttribute("src", src.replace(/\s+/g, ""));
        copyAttrs(el, img, marks);
        into.appendChild(img);
        continue;
      }
      const copy = doc.createElement(tag.toLowerCase());
      copyAttrs(el, copy, marks);
      if (tag === "A") {
        const href = el.getAttribute("href")?.trim() ?? "";
        if (SAFE_HREF.test(href)) {
          copy.setAttribute("href", href);
          copy.setAttribute("rel", "noopener noreferrer");
        }
      }
      clean(el, copy, doc, marks);
      into.appendChild(copy);
    }
  }
}

/**
 * HTML seguro para o editor e para o envio: sem script, eventos, recurso externo nem imagem remota.
 * `foreign` é o que vem de fora (colado ou arrastado): perde as marcas de assinatura e de citação, senão um trecho
 * copiado de outra mensagem do app passaria por assinatura de quem escreve e sumiria na troca de conta.
 */
export function sanitizeHtml(html: string, foreign = false): string {
  const src = new DOMParser().parseFromString(html, "text/html");
  const out = document.implementation.createHTMLDocument("");
  clean(src.body, out.body, out, !foreign);
  return out.body.innerHTML;
}

const BLOCK = new Set(["DIV", "P", "UL", "OL", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "PRE", "TABLE", "TR", "HR", "CENTER"]);

function walk(root: Node): string {
  let out = "";
  const newline = () => { if (out && !out.endsWith("\n")) out += "\n"; };
  const visit = (n: Node, listIndex?: { i: number; ordered: boolean }) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = (n.textContent ?? "").replace(ZERO_WIDTH, "").replace(/ /g, " ").replace(/[ \t\r\n]+/g, " ");
      if (t !== " " || (out && !out.endsWith("\n"))) out += t;
      return;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const el = n as Element;
    const tag = el.tagName;
    if (tag === "BR") { out += "\n"; return; }
    if (tag === "HR") { newline(); out += "---\n"; return; }
    if (tag === "IMG") { const alt = el.getAttribute("alt")?.trim(); if (alt) out += `[${alt}]`; return; }
    if (tag === "BLOCKQUOTE") {
      const inner = walk(el).replace(/\n+$/, "");
      newline();
      out += inner.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n") + "\n";
      return;
    }
    if (tag === "UL" || tag === "OL") {
      newline();
      const state = { i: 0, ordered: tag === "OL" };
      el.childNodes.forEach((c) => visit(c, state));
      newline();
      return;
    }
    if (tag === "LI") {
      newline();
      out += listIndex?.ordered ? `${++listIndex.i}. ` : "- ";
    } else if (BLOCK.has(tag)) {
      newline();
      // O separador que os leitores de e-mail reconhecem como começo da assinatura.
      if (el.classList.contains(SIGNATURE_CLASS)) out += "-- \n";
    }
    if (tag === "TD" || tag === "TH") {
      el.childNodes.forEach((c) => visit(c));
      out += " ";
      return;
    }
    el.childNodes.forEach((c) => visit(c));
    if (tag === "A") {
      const href = el.getAttribute("href") ?? "";
      const label = (el.textContent ?? "").trim();
      if (href && label && href !== label && href.replace(/^mailto:/i, "") !== label) out += ` (${href})`;
    }
    if (BLOCK.has(tag)) newline();
    if (tag === "P" || /^H\d$/.test(tag)) out += "\n";
  };
  root.childNodes.forEach((c) => visit(c));
  return out;
}

/** Texto simples de um nó já montado (o corpo do editor), sem reler o HTML. */
export function nodeToText(root: Node): string {
  return walk(root)
    .split("\n")
    .map((l) => (l === "-- " ? l : l.replace(/[ \t]+$/, "")))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+|\n+$/g, "");
}

/** Versão em texto simples (parte `text/plain`): listas com "- ", citações com "> ", links com a URL, assinatura depois de "-- ". */
export function htmlToText(html: string): string {
  return nodeToText(new DOMParser().parseFromString(html, "text/html").body);
}

/** Fonte padrão das mensagens escritas (Configurações, Escrita). */
export interface OutFont { family: string; size: number }

/**
 * HTML de saída: citações ganham o recuo e a barra que os leitores de e-mail esperam, e o corpo vai dentro da fonte
 * padrão (sem ela o Outlook mostra Times New Roman). Chamar de novo sobre o próprio resultado dá o mesmo HTML.
 */
export function outgoingHtml(html: string, font?: OutFont): string {
  const safe = sanitizeHtml(html).replace(ZERO_WIDTH, "");
  if (!safe.trim()) return "";
  const body = safe.replace(/<blockquote>/g, '<blockquote style="margin:0 0 0 .8ex;padding-left:1ex;border-left:2px solid #ccc">');
  if (!font) return body;
  // A família vem das configurações: só entra se for uma lista de nomes, para não levar outras declarações junto.
  const family = FACE.test(font.family) ? `font-family:${esc(font.family)};` : "";
  return `<div class="${BODY_CLASS}" style="${family}font-size:${Number(font.size) || 11}pt">${body}</div>`;
}
