// Assinatura repetida nas bolhas da conversa: o fim que um remetente repete em 2+ mensagens do fio fica recolhido.

export interface BubbleText {
  id: number;
  /** Endereço do remetente (comparado sem caixa). */
  from: string;
  text: string;
}

export interface BubbleSplit {
  /** Texto sem a assinatura repetida (o texto inteiro quando não há). */
  body: string;
  /** Assinatura recolhida; "" quando não há. */
  sig: string;
}

const MIN_SIG_LINES = 2;

/** Quantas linhas finais `a` e `b` têm em comum. */
function commonTail(a: string[], b: string[]): number {
  let k = 0;
  while (k < a.length && k < b.length && a[a.length - 1 - k].trim() === b[b.length - 1 - k].trim()) k++;
  return k;
}

/**
 * Por mensagem, separa o fim que o mesmo remetente repete em outra mensagem do fio (2+ linhas com texto).
 * Na dúvida, não recolhe: sem outra mensagem do remetente, fim curto, ou assinatura que seria o texto todo.
 */
export function splitSignatures(msgs: BubbleText[]): Map<number, BubbleSplit> {
  const split = msgs.map((m) => ({ m, l: m.text.replace(/\r\n/g, "\n").trimEnd().split("\n") }));
  const out = new Map<number, BubbleSplit>();
  for (const { m, l } of split) {
    const from = m.from.toLowerCase();
    let k = 0;
    for (const o of split) if (o.m.id !== m.id && o.m.from.toLowerCase() === from) k = Math.max(k, commonTail(l, o.l));
    // Linhas em branco no começo do trecho comum ficam no corpo; um "--" logo antes vai junto da assinatura.
    while (k > 0 && !l[l.length - k].trim()) k--;
    if (k < l.length && /^--\s*$/.test(l[l.length - k - 1])) k++;
    const sig = l.slice(l.length - k);
    const body = l.slice(0, l.length - k).join("\n").trimEnd();
    const enough = sig.filter((x) => /[\p{L}\p{N}]/u.test(x)).length >= MIN_SIG_LINES;
    out.set(m.id, enough && /[\p{L}\p{N}]/u.test(body) ? { body, sig: sig.join("\n") } : { body: m.text, sig: "" });
  }
  return out;
}

/** Marcador que Gmail e Outlook deixam no texto no lugar da imagem: "[image: foto.jpg]", "[cid:image001.png@01DA…]". */
const IMG_MARK = /^[ \t]*\[(?:image|imagem|cid):[^\]\n]*\][ \t]*(?:\n|$)/gim;
export const dropImageMarks = (text: string) => text.replace(IMG_MARK, "");

export type BubbleHtml = Omit<BubbleText, "text"> & { html: string };

/** `<img>` embutida (`cid:` que o núcleo já trocou por `data:`); imagem remota fica para o "Ver original". */
const IMG = /<img\b[^>]*?\ssrc\s*=\s*(["'])(data:image\/[^"']+)\1/gi;
/** Imagem que o mesmo remetente repete fora da citação e menor que isto (em caracteres do `data:`) é logo de assinatura. */
const LOGO_MAX = 40_000;
/** HTML sem a citação: do primeiro ao último `<blockquote>` e, no Outlook, tudo a partir do `divRplyFwdMsg`. */
function unquoted(html: string) {
  const lower = html.toLowerCase();
  const start = lower.indexOf("<blockquote");
  const end = lower.lastIndexOf("</blockquote>");
  const out = start >= 0 && end > start ? html.slice(0, start) + html.slice(end + 13) : html;
  return out.split(/id=["']?divRplyFwdMsg/i)[0];
}
const srcsOf = (html: string) => [...new Set(Array.from(html.matchAll(IMG), (x) => x[2]))];

/**
 * Por mensagem (na ordem do fio), as imagens embutidas que aparecem ali pela primeira vez.
 * Ficam de fora as que já vieram numa mensagem anterior (citação) e o logo que o remetente repete na assinatura.
 */
export function freshImages(msgs: BubbleHtml[]): Map<number, string[]> {
  const all = msgs.map((m) => ({ m, from: m.from.toLowerCase(), srcs: srcsOf(m.html) }));
  const own = new Map<string, number>();
  for (const { m, from } of all) for (const src of srcsOf(unquoted(m.html))) own.set(`${from}\n${src}`, (own.get(`${from}\n${src}`) ?? 0) + 1);
  const logo = (from: string, src: string) => src.length < LOGO_MAX && (own.get(`${from}\n${src}`) ?? 0) >= 2;
  const seen = new Set<string>();
  const out = new Map<number, string[]>();
  for (const { m, from, srcs } of all) {
    // Só a parte fora da citação: imagem citada não aparece nem quando a mensagem original não carregou.
    out.set(m.id, srcsOf(unquoted(m.html)).filter((src) => !seen.has(src) && !logo(from, src)));
    srcs.forEach((src) => seen.add(src));
  }
  return out;
}

export type TextPart = string | { url: string } | { email: string };

// O e-mail começa no início de um trecho (lookbehind) e a parte local tem teto: sem isso, 1 MB de "a.a.a." é quadrático.
const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"]*[^\s<>".,;:!?)\]']|(?<![\w.+-])[\w.+-]{1,64}@[\w-]+(?:\.[\w-]+)+\b/gi;
const WEB = /^(?:https?:|www\.)/i;

/** Destino de um link de `linkParts` (`www.` sem esquema abre em https). */
export const hrefOf = (url: string) => (/^www\./i.test(url) ? `https://${url}` : url);

/** Texto com links e endereços de e-mail separados, para virarem clicáveis na bolha. */
export function linkParts(text: string): TextPart[] {
  const out: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    const web = WEB.test(m[0]);
    // "...ana@x.com" ou "-ana@x.com": a pontuação da frente é do texto, não do endereço.
    const lead = web ? 0 : /^[.+-]*/.exec(m[0])![0].length;
    if (m[0][lead] === "@") continue;
    const start = m.index + lead;
    if (start > last) out.push(text.slice(last, start));
    // ")" final fica fora do link, salvo quando fecha um "(" do próprio endereço (Wikipedia: ".../Foo_(bar)").
    const url = web && m[0].includes("(") && text[m.index + m[0].length] === ")" ? m[0] + ")" : m[0].slice(lead);
    out.push(web ? { url } : { email: url });
    last = start + url.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
