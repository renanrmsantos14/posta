// E-mail de texto puro em blocos: parágrafo, trecho alinhado por espaços, citação (`>`) e assinatura (`-- `).
// Tudo por linha, em tempo linear: um e-mail de 1 MB não pode travar a tela.

export type TextBlock =
  | { kind: "text" | "cols" | "sig"; text: string; plain?: true }
  | { kind: "quote"; blocks: TextBlock[] };

export interface ParsedText {
  blocks: TextBlock[];
  /** Citação final reconhecida pelo núcleo (`fresh`): "Em …, X escreveu:" ou cabeçalho do Outlook, com o que vem depois. */
  tail: TextBlock[];
}

const QUOTE = /^[ \t]{0,3}>/;
const SIG = /^-- ?$/;
/** "--" seguido de muito texto é divisor, não assinatura. */
const SIG_MAX = 20;
/** Citação mais funda que isto fica como texto. */
const MAX_DEPTH = 6;
/** Depois disto o resto entra num bloco só: milhares de parágrafos travam o DOM. */
const MAX_BLOCKS = 1000;
/** Colunas montadas com espaços: dois ou mais no meio da linha (depois de ponto é só espaçamento de frase) ou tabulação. */
const GAP = /\S(?:\t| {3,})\S|[^\s.!?…] {2}\S/;
const COLS_MAX_LINE = 160;
/** Caracteres do e-mail que ganham link, somando todos os blocos: dezenas de milhares de âncoras travam a tela. */
const LINKED_MAX = 200_000;

interface Budget { left: number }

const blank = (l: string) => !l.trim();

/** Um parágrafo (sem linha em branco no meio): o trecho entre a primeira e a última linha alinhada vai monoespaçado. */
function paragraph(lines: string[], out: TextBlock[]) {
  let first = -1, last = -1, hits = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].length > COLS_MAX_LINE || !GAP.test(lines[i])) continue;
    if (first < 0) first = i;
    last = i;
    hits++;
  }
  if (hits < 2) return void out.push({ kind: "text", text: lines.join("\n") });
  if (first > 0) out.push({ kind: "text", text: lines.slice(0, first).join("\n") });
  out.push({ kind: "cols", text: lines.slice(first, last + 1).join("\n") });
  if (last + 1 < lines.length) out.push({ kind: "text", text: lines.slice(last + 1).join("\n") });
}

function parse(lines: string[], depth: number, budget: Budget): TextBlock[] {
  const out: TextBlock[] = [];
  const n = lines.length;
  let i = 0;
  while (i < n) {
    if (blank(lines[i])) { i++; continue; }
    if (budget.left <= 0) {
      out.push({ kind: "text", text: lines.slice(i).join("\n") });
      break;
    }
    budget.left--;
    if (depth < MAX_DEPTH && QUOTE.test(lines[i])) {
      // Linha em branco entre duas linhas citadas não parte a citação.
      let end = i;
      for (let k = i; k < n; k++) {
        if (QUOTE.test(lines[k])) end = k + 1;
        else if (!blank(lines[k])) break;
      }
      const inner = lines.slice(i, end).map((l) => l.replace(/^[ \t]{0,3}> ?/, ""));
      out.push({ kind: "quote", blocks: parse(inner, depth + 1, budget) });
      i = end;
      continue;
    }
    let end = i + 1;
    while (end < n && !blank(lines[end]) && !(depth < MAX_DEPTH && QUOTE.test(lines[end]))) end++;
    paragraph(lines.slice(i, end), out);
    i = end;
  }
  return out;
}

/** Onde começa e termina a assinatura do próprio remetente (fora de citação), ou null. */
function signature(lines: string[]): [number, number] | null {
  let at = lines.length - 1;
  while (at >= 0 && !SIG.test(lines[at])) at--;
  if (at < 0) return null;
  let end = at + 1;
  while (end < lines.length && !QUOTE.test(lines[end])) end++;
  while (end > at + 1 && blank(lines[end - 1])) end--;
  return end - at > 1 && end - at <= SIG_MAX ? [at, end] : null;
}

/** Marca `plain` (sem link) o bloco que estoura o teto e os seguintes. */
function capLinks(blocks: TextBlock[], budget: Budget) {
  for (const b of blocks) {
    if (b.kind === "quote") capLinks(b.blocks, budget);
    else if ((budget.left -= b.text.length) < 0) b.plain = true;
  }
}

export function parseText(text: string, fresh?: string | null): ParsedText {
  const all = text.replace(/\r\n?/g, "\n");
  let head = all, rest = "";
  if (fresh) {
    const start = all.length - all.trimStart().length;
    const cut = fresh.replace(/\r\n?/g, "\n");
    if (all.startsWith(cut, start)) {
      head = all.slice(0, start + cut.length);
      rest = all.slice(start + cut.length);
    }
  }
  const budget = { left: MAX_BLOCKS };
  const lines = head.split("\n");
  const sig = signature(lines);
  const blocks = sig
    ? [
        ...parse(lines.slice(0, sig[0]), 0, budget),
        { kind: "sig" as const, text: lines.slice(sig[0], sig[1]).join("\n") },
        ...parse(lines.slice(sig[1]), 0, budget),
      ]
    : parse(lines, 0, budget);
  const tail = rest.trim() ? parse(rest.split("\n"), 0, budget) : [];
  const links = { left: LINKED_MAX };
  capLinks(blocks, links);
  capLinks(tail, links);
  return { blocks, tail };
}
