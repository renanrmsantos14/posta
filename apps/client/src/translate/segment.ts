// Divide o HTML de um e-mail em trechos de texto para traduzir e remonta com a tradução, sem mexer na estrutura.
// Cada trecho é uma sequência de nós "em linha" (texto, <b>, <a>, <span>…) entre blocos (<p>, <td>, <div>…) ou <br>.
// O tradutor recebe o HTML do trecho (links e negrito vão junto) e devolve o mesmo trecho traduzido; o resto do documento
// (tabelas, estilos, imagens, atributos) não passa pelo tradutor. Sem dependência de navegador: recebe o Document pronto,
// para o teste rodar no Node com um DOM simples.

/** Elementos que formam um trecho junto com o texto ao redor. Tudo o que não está aqui é tratado como bloco. */
const INLINE = new Set([
  "a", "abbr", "b", "bdi", "bdo", "big", "cite", "data", "del", "dfn", "em", "font", "i", "img", "ins", "label", "mark",
  "q", "s", "small", "span", "strike", "strong", "sub", "sup", "time", "tt", "u", "var", "wbr",
]);
/** Conteúdo que não se traduz: código, estilos, scripts (já removidos antes de exibir, mas por garantia). */
const SKIP = new Set(["script", "style", "code", "pre", "kbd", "samp", "textarea", "noscript", "svg", "math", "head", "title"]);
const LETTER = /\p{L}/u;

/** Um trecho para traduzir: o HTML (com marcação em linha) e os nós que ele substitui. */
export interface Segment {
  html: string;
  nodes: Node[];
}

const isElement = (n: Node): n is Element => n.nodeType === 1;
const tag = (n: Node) => (isElement(n) ? n.tagName.toLowerCase() : "");
const skipped = (el: Element) =>
  SKIP.has(tag(el)) || el.getAttribute("translate") === "no" || /(^|\s)notranslate(\s|$)/.test(el.getAttribute("class") ?? "");

/** Um elemento em linha só entra no trecho se nada dentro dele for bloco (ex.: `<a><div>…</div></a>` vira contêiner). */
function inlineOnly(n: Node): boolean {
  if (n.nodeType === 3) return true;
  if (!isElement(n)) return n.nodeType === 8; // comentário acompanha o texto
  if (!INLINE.has(tag(n)) || skipped(n)) return false;
  for (const c of Array.from(n.childNodes)) if (!inlineOnly(c)) return false;
  return true;
}

function htmlOf(nodes: Node[]) {
  let s = "";
  for (const n of nodes) {
    if (n.nodeType === 3) s += escapeText(n.nodeValue ?? "");
    else if (isElement(n)) s += n.outerHTML;
  }
  return s;
}

const escapeText = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "&nbsp;");

/** Junta os trechos traduzíveis do documento, na ordem de leitura. */
export function segments(root: Element, limit = Infinity): Segment[] {
  const out: Segment[] = [];
  let size = 0;
  const walk = (parent: Element) => {
    let run: Node[] = [];
    const flush = () => {
      // Espaço nas bordas fica fora: o tradutor costuma apará-lo e o texto grudaria no vizinho.
      if (run.some((n) => LETTER.test(n.textContent ?? ""))) {
        const html = htmlOf(run);
        out.push({ html, nodes: run });
        size += html.length;
      }
      run = [];
    };
    for (const n of Array.from(parent.childNodes)) {
      if (size >= limit) break;
      if (tag(n) === "br") { flush(); continue; }
      if (inlineOnly(n)) { run.push(n); continue; }
      flush();
      if (isElement(n) && !skipped(n)) walk(n);
    }
    flush();
  };
  walk(root);
  return out;
}

/** Espaços das bordas do trecho original, para devolver em volta da tradução. */
function edges(html: string): [string, string] {
  const m = /^(\s*)[\s\S]*?(\s*)$/.exec(html);
  return [m?.[1] ?? "", m?.[2] ?? ""];
}

/** Troca os nós de cada trecho pelo HTML traduzido (mesma ordem de `segments`). Trecho sem tradução fica como estava. */
export function apply(doc: Document, segs: Segment[], translated: (string | undefined)[]) {
  segs.forEach((seg, i) => {
    const t = translated[i];
    if (t === undefined || !seg.nodes.length) return;
    const [lead, trail] = edges(seg.html);
    const box = doc.createElement("div");
    box.innerHTML = lead + t.trim() + trail;
    const first = seg.nodes[0];
    const parent = first.parentNode;
    if (!parent) return;
    for (const c of Array.from(box.childNodes)) parent.insertBefore(c, first);
    for (const n of seg.nodes) n.parentNode?.removeChild(n);
  });
}

/** Agrupa os trechos em lotes de até `max` caracteres: cada lote é traduzido de uma vez, e o leitor recebe o progresso. */
export function batches<T extends { html: string }>(segs: T[], max = 4000): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let size = 0;
  for (const s of segs) {
    if (cur.length && size + s.html.length > max) { out.push(cur); cur = []; size = 0; }
    cur.push(s);
    size += s.html.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Texto puro (e-mail sem HTML): cada linha com letras é um trecho; o prefixo de citação ("> ") e a indentação ficam. */
export function textSegments(text: string) {
  // E-mail vindo do IMAP chega com CRLF; `s` para um "\r" solto não derrubar o exec.
  const lines = text.split(/\r?\n/);
  const segs: { i: number; prefix: string; html: string }[] = [];
  lines.forEach((line, i) => {
    const m = /^([\s>]*)(.*)$/s.exec(line)!;
    if (LETTER.test(m[2])) segs.push({ i, prefix: m[1], html: escapeText(m[2]) });
  });
  return { lines, segs };
}

const unescape = (h: string) => {
  const s = h.replace(/<[^>]*>/g, "");
  return s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
};

/** Remonta o texto puro com as linhas traduzidas. */
export function applyText(parts: ReturnType<typeof textSegments>, translated: (string | undefined)[]) {
  const lines = [...parts.lines];
  parts.segs.forEach((s, k) => {
    const t = translated[k];
    if (t !== undefined) lines[s.i] = s.prefix + unescape(t).trim();
  });
  return lines.join("\n");
}

/** Texto visível do HTML para detectar o idioma (sem citações longas pesando demais: só o começo). */
export function sampleText(root: Element, max = 3000) {
  // Para de percorrer ao juntar `max` caracteres: newsletter grande não pesa na abertura de cada mensagem.
  return segments(root, max).map((s) => unescape(s.html)).join("\n").slice(0, max);
}
