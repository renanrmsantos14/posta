// Conversa em bolhas: só o texto novo de cada mensagem (`fresh`, cortado no mail-core), com as imagens embutidas que
// são novas ali e os anexos; citação e assinatura repetida ficam recolhidas, texto longo também. "Ver original" volta
// à conversa completa, com a formatação da mensagem.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ShieldWarning } from "@phosphor-icons/react";
import { addrOf } from "./aliases";
import { Attachments } from "./Attachments";
import { dropImageMarks, freshImages, hrefOf, linkParts, splitSignatures } from "./bubbleText";
import { fmtLong, shortDate } from "./dates";
import { openLink, type BodyContext } from "./HtmlBody";
import { ExtrasTop, InnerMessages } from "./MessageExtras";
import { suspiciousSender } from "./phishing";
import type { Attachment, MessageDetail, MessageSummary } from "./api";

interface Props {
  thread: MessageSummary[];
  /** A mensagem aberta e os corpos já carregados das outras do fio. */
  current: MessageDetail;
  bodies: Record<number, MessageDetail>;
  /** Meus endereços (contas e aliases, minúsculos): essas bolhas vão à direita. */
  own: Set<string>;
  onContact: (e: React.MouseEvent<HTMLElement>, addr: string) => void;
  onSaveAttachment: (id: number, a: Attachment) => void;
  onDragAttachment: (e: React.PointerEvent, id: number, a: Attachment) => void;
  /** Anexo sendo salvo ("id:índice"): o chip fica desabilitado, como na conversa normal. */
  savingAtt: string | null;
  /** Desliga as bolhas e abre a mensagem na conversa completa. */
  onOriginal: (id: number) => void;
  /** Para a mensagem encaminhada dentro de uma bolha: imagens remotas e menu de contexto. */
  imagesOk: Set<number>;
  onShowImages: (id: number) => void;
  onContext: BodyContext;
}

function Linked({ text, onContact }: { text: string; onContact: Props["onContact"] }) {
  return linkParts(text).map((p, i) =>
    typeof p === "string" ? p
    : "url" in p ? <a key={i} href={hrefOf(p.url)} onClick={(e) => { e.preventDefault(); openLink(hrefOf(p.url)); }}>{p.url}</a>
    : <button key={i} type="button" className="contact-link" onClick={(e) => onContact(e, p.email)}>{p.email}</button>,
  );
}

/** Texto que passa de ~14 linhas fica cortado, com "Ler tudo". */
function Clamped({ text, onContact }: { text: string; onContact: Props["onContact"] }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  const [all, setAll] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || all) return;
    const ro = new ResizeObserver(() => setLong(el.scrollHeight > el.clientHeight + 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, [all, text]);
  return (
    <>
      <p ref={ref} className="bubble-text" data-clamp={!all || undefined} data-long={long || undefined}><Linked text={text} onContact={onContact} /></p>
      {long && (
        <button type="button" className="btn ghost small bubble-read" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Mostrar menos" : "Ler tudo"}
        </button>
      )}
    </>
  );
}

export function Bubbles({ thread, current, bodies, own, onContact, onSaveAttachment, onDragAttachment, savingAtt, onOriginal, imagesOk, onShowImages, onContext }: Props) {
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const flip = (k: string) => setOpened((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const bodyOf = (id: number) => (id === current.id ? current : bodies[id]);
  const { splits, images } = useMemo(() => {
    const loaded = thread.flatMap((t) => {
      const d = bodyOf(t.id);
      return d ? [{ id: t.id, from: addrOf(d.from_addr), text: dropImageMarks(d.fresh ?? d.body_text), html: d.body_html }] : [];
    });
    return { splits: splitSignatures(loaded), images: freshImages(loaded) };
  }, [thread, current, bodies]); // bodyOf deriva só de current e bodies
  return (
    <ol className="bubbles" aria-label="Conversa, só o texto novo">
      {thread.map((t) => {
        const d = bodyOf(t.id);
        const name = t.from_name || t.from_addr;
        const mine = own.has(addrOf(t.from_addr).toLowerCase());
        const s = splits.get(t.id);
        const imgs = images.get(t.id) ?? [];
        const quote = opened.has(`q${t.id}`);
        const sig = opened.has(`s${t.id}`);
        const suspicious = d && d.role !== "junk" ? suspiciousSender(d.from_name, d.from_addr, d.reply_addr) : null;
        const hasText = !!s?.body.trim();
        return (
          <li key={t.id} className="bubble" data-mine={mine || undefined}>
            <div className="bubble-head">
              <span className="avatar" aria-hidden>{name[0]?.toUpperCase()}</span>
              <button type="button" className="contact-link bubble-from" onClick={(e) => onContact(e, t.from_name ? `${t.from_name} <${t.from_addr}>` : t.from_addr)}>{name}</button>
              <time className="bubble-date" dateTime={new Date(t.date * 1000).toISOString()} title={fmtLong.format(new Date(t.date * 1000))}>{shortDate(t.date)}</time>
            </div>
            {suspicious && <p className="bubble-warn" role="status"><ShieldWarning size={14} weight="bold" aria-hidden /> {suspicious}</p>}
            {d && <ExtrasTop d={d} saving={savingAtt} onSave={onSaveAttachment} />}
            {!d || !s ? (
              <p className="bubble-text bubble-loading">{t.snippet}</p>
            ) : quote ? (
              <p className="bubble-text"><Linked text={dropImageMarks(d.body_text)} onContact={onContact} /></p>
            ) : (
              <>
                {hasText && <Clamped text={s.body} onContact={onContact} />}
                {!hasText && !imgs.length && !d.attachments.length && <p className="bubble-text bubble-loading">(sem texto)</p>}
                {s.sig && sig && <p className="bubble-text bubble-sig">{s.sig}</p>}
              </>
            )}
            {imgs.length > 0 && (
              <div className="bubble-imgs">
                {imgs.map((src, i) => {
                  const big = opened.has(`i${t.id}:${i}`);
                  return (
                    <button key={i} type="button" className="bubble-img" aria-pressed={big}
                      title={big ? "Diminuir imagem" : "Ampliar imagem"} onClick={() => flip(`i${t.id}:${i}`)}>
                      <img src={src} alt={`Imagem ${i + 1} de ${name}`} loading="lazy" />
                    </button>
                  );
                })}
              </div>
            )}
            {d && <InnerMessages d={d} remote={imagesOk.has(d.id)} bannerAbove={false} onShowImages={onShowImages} onContext={onContext} />}
            {d && d.attachments.length > 0 && (
              <Attachments id={d.id} attachments={d.attachments} saving={savingAtt} onSave={onSaveAttachment} onDrag={onDragAttachment} />
            )}
            {d && s && (d.fresh != null || s.sig || d.body_html) && (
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
                {d.body_html && (
                  <button type="button" className="btn ghost small" title="Abrir na conversa completa, com a formatação, as imagens e os links da mensagem"
                    onClick={() => onOriginal(d.id)}>
                    Ver original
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
