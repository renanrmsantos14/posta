// Conversa em bolhas: só o texto novo de cada mensagem (`fresh`, cortado no mail-core); citação e assinatura
// repetida ficam recolhidas, com "Ver citação" e "Ver assinatura".
import { useState } from "react";
import { Paperclip, ShieldWarning } from "@phosphor-icons/react";
import { addrOf } from "./aliases";
import { splitSignatures } from "./bubbles";
import { fmtLong, shortDate } from "./dates";
import { fmtSize } from "./format";
import { suspiciousSender } from "./phishing";
import type { Attachment, MessageDetail, MessageSummary } from "./api";

interface Props {
  thread: MessageSummary[];
  /** Corpo de cada mensagem do fio já aberto (a atual e as carregadas ao ligar as bolhas). */
  bodyOf: (id: number) => MessageDetail | undefined;
  /** Meus endereços (contas e aliases, minúsculos): essas bolhas vão à direita. */
  own: Set<string>;
  onContact: (e: React.MouseEvent<HTMLElement>, addr: string) => void;
  onSaveAttachment: (id: number, a: Attachment) => void;
  /** Anexo sendo salvo ("id:índice"): o chip fica desabilitado, como na conversa normal. */
  savingAtt: string | null;
}

export function Bubbles({ thread, bodyOf, own, onContact, onSaveAttachment, savingAtt }: Props) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const flip = (k: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const texts = thread.flatMap((t) => {
    const d = bodyOf(t.id);
    return d ? [{ id: t.id, from: addrOf(d.from_addr), text: d.fresh ?? d.body_text }] : [];
  });
  const splits = splitSignatures(texts);
  return (
    <ol className="bubbles" aria-label="Conversa, só o texto novo">
      {thread.map((t) => {
        const d = bodyOf(t.id);
        const name = t.from_name || t.from_addr;
        const mine = own.has(addrOf(t.from_addr).toLowerCase());
        const s = splits.get(t.id);
        const quote = open.has(`q${t.id}`);
        const sig = open.has(`s${t.id}`);
        const suspicious = d && d.role !== "junk" ? suspiciousSender(d.from_name, d.from_addr, d.reply_addr) : null;
        return (
          <li key={t.id} className="bubble" data-mine={mine || undefined}>
            <div className="bubble-head">
              <span className="avatar" aria-hidden>{name[0]?.toUpperCase()}</span>
              <button type="button" className="contact-link bubble-from" onClick={(e) => onContact(e, t.from_name ? `${t.from_name} <${t.from_addr}>` : t.from_addr)}>{name}</button>
              <time className="bubble-date" dateTime={new Date(t.date * 1000).toISOString()} title={fmtLong.format(new Date(t.date * 1000))}>{shortDate(t.date)}</time>
            </div>
            {suspicious && <p className="bubble-warn" role="status"><ShieldWarning size={14} weight="bold" aria-hidden /> {suspicious}</p>}
            {!d || !s ? (
              <p className="bubble-text bubble-loading">{t.snippet}</p>
            ) : quote ? (
              <p className="bubble-text">{d.body_text}</p>
            ) : (
              <>
                <p className="bubble-text">{s.body}</p>
                {s.sig && sig && <p className="bubble-text bubble-sig">{s.sig}</p>}
              </>
            )}
            {d && d.attachments.length > 0 && (
              <ul className="attachments" aria-label="Anexos">
                {d.attachments.map((a) => (
                  <li key={a.index}>
                    <button type="button" className="chip attachment" disabled={savingAtt === `${d.id}:${a.index}`} title={`Salvar e abrir ${a.name}`} onClick={() => onSaveAttachment(d.id, a)}>
                      <Paperclip size={14} weight="bold" aria-hidden />
                      <span className="chip-name">{a.name}</span>
                      <span className="chip-size">{fmtSize(a.size)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {d && s && (d.fresh != null || s.sig) && (
              <div className="bubble-more">
                {d.fresh != null && (
                  <button type="button" className="btn ghost small" aria-expanded={quote} onClick={() => flip(`q${t.id}`)}>
                    {quote ? "Esconder citação" : "Ver citação"}
                  </button>
                )}
                {s.sig && !quote && (
                  <button type="button" className="btn ghost small" aria-expanded={sig} onClick={() => flip(`s${t.id}`)}>
                    {sig ? "Esconder assinatura" : "Ver assinatura"}
                  </button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
