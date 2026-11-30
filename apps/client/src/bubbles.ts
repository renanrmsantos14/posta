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
