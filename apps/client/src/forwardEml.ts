// "Encaminhar como anexo": rótulo, assunto e preparo dos `.eml`. Puro; quem abre o Composer é o App.
import type { MessageSummary, OutAttachment } from "./api";

/** Rótulo do item (menu, faixa, celular): "Encaminhar como anexo" ou "Encaminhar 3 como anexo". */
export const emlLabel = (n: number) => (n > 1 ? `Encaminhar ${n} como anexo` : "Encaminhar como anexo");

/** "Enc: <assunto>" para uma mensagem; "Enc: N mensagens" para várias. Não repete o prefixo se o assunto já é de encaminhamento. */
export function emlSubject(ms: Pick<MessageSummary, "subject">[]): string {
  if (ms.length !== 1) return `Enc: ${ms.length} mensagens`;
  const s = ms[0].subject.trim();
  if (/^(fwd?|enc):/i.test(s)) return s;
  return `Enc: ${s || "(sem assunto)"}`;
}

/** Os `.eml` de `ms` pela ordem da lista; falha com o motivo (sem conexão, grande demais). */
export async function prepareEml(ms: MessageSummary[], fetchEml: (ids: number[]) => Promise<OutAttachment[]>): Promise<OutAttachment[]> {
  const atts = await fetchEml(ms.map((m) => m.id));
  if (atts.length !== ms.length) throw new Error("nem todas as mensagens foram baixadas");
  return atts;
}
