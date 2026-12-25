// Painel de leitura: cabeçalho, destinatários (com cartão de contato), anexos, corpo (HtmlBody) e a conversa dobrável.
import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowsIn, ArrowsOut, CaretUp, ChatsCircle, ShieldWarning, WarningCircle, WifiSlash } from "@phosphor-icons/react";
import { HtmlBody, ZoomControls, hasRemoteImages, openLink, type BodyContext } from "./HtmlBody";
import { ExtrasTop, InnerMessages, InviteMail } from "./MessageExtras";
import { repeatsInvite } from "./invite";
import { TextBody } from "./TextBody";
import { PageLayout } from "./layout/primitives";
import { parseContact } from "./ContactCard";
import { addrOf } from "./aliases";
import { fmtLong, shortDate } from "./dates";
import { suspiciousSender } from "./phishing";
import { api, type Attachment, type MessageDetail, type MessageSummary, type Unsubscribe } from "./api";
import { ImportanceMark } from "./ImportanceMark";
import { Bubbles } from "./Bubbles";
import { Attachments } from "./Attachments";
import { toast } from "./toast";
import { useTranslation } from "./translate/useTranslation";
import { TranslateBar } from "./translate/TranslateBar";

export const splitAddrs = (v: string) => v.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => x.trim()).filter(Boolean);

/** "Abrindo…" só depois de 300 ms: abrir do cache não pisca. */
function Opening() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShow(true), 300);
    return () => clearTimeout(t);
  }, []);
  return <div className="reader-empty" role="status" aria-live="polite"><p className="reader-opening">{show ? "Abrindo…" : ""}</p></div>;
}

export interface ReaderPaneProps {
  /** Mensagem aberta (já filtrada pela seleção); null mostra o painel vazio. */
  detail: MessageDetail | null;
  /** Motivo de a mensagem selecionada não ter aberto; mostra um estado vazio com "Tentar de novo". */
  error: string | null;
  /** A mensagem selecionada ainda está sendo aberta (busca do corpo no servidor). */
  opening: boolean;
  onRetry: () => void;
  selectedId: number | null;
  threaded: boolean;
  thread: MessageSummary[];
  bodies: Record<number, MessageDetail>;
  expanded: Set<number>;
  /** Conversa em bolhas (só o texto novo); só vale com `threaded`, e o interruptor é por conversa. */
  bubbles: boolean;
  onBubbles: (on: boolean) => void;
  /** "Ver original" numa bolha: desliga as bolhas e abre essa mensagem na conversa completa. */
  onOriginal: (id: number) => void;
  /** Meus endereços (contas e aliases, minúsculos), para alinhar minhas bolhas à direita. */
  own: Set<string>;
  full: boolean;
  viaKeyboard: boolean;
  folderLabel: string;
  hasMessages: boolean;
  imagesOk: Set<number>;
  /** Remetentes com imagens remotas sempre liberadas (setting `images:trusted`). */
  imagesFrom: Set<string>;
  savingAtt: string | null;
  /** Barra de ações do celular (a faixa de comandos cobre o desktop). */
  mobileActions: ReactNode;
  /** Diálogos que cobrem o leitor (confirmação de exclusão). */
  children?: ReactNode;
  onFull: (on: boolean) => void;
  onBack: () => void;
  onContact: (e: React.MouseEvent<HTMLElement>, addr: string) => void;
  onReaderContext: BodyContext;
  onToggleThread: (id: number) => void;
  onShowImages: (id: number) => void;
  onTrustSender: (addr: string) => void;
  /** "Relatar phishing" do aviso de remetente suspeito: pede confirmação e move para o Spam. */
  onReportPhishing: (d: MessageDetail) => void;
  onSaveAttachment: (id: number, a: Attachment) => void;
  /** Botão pressionado no anexo: arrastar para fora da janela entrega o arquivo ao sistema. */
  onDragAttachment: (e: React.PointerEvent, id: number, a: Attachment) => void;
}

function Recipients({ label, v, onContact }: { label: string; v: string; onContact: ReaderPaneProps["onContact"] }) {
  const list = splitAddrs(v);
  if (!list.length) return null;
  return (
    <div className="meta-to">
      <span className="meta-to-label">{label}</span>
      {list.slice(0, 6).map((a) => {
        const c = parseContact(a);
        return <button key={a} type="button" className="contact-chip" title={c.addr} onClick={(e) => onContact(e, a)}>{c.name || c.addr}</button>;
      })}
      {list.length > 6 && <span className="meta-more">+{list.length - 6}</span>}
    </div>
  );
}

/** "Cancelar inscrição" para mensagens de lista (`List-Unsubscribe`). Só age num clique; por email, pede confirmação antes. */
function UnsubscribeBar({ id }: { id: number }) {
  const [offer, setOffer] = useState<Unsubscribe | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setOffer(null);
    setConfirm(false);
    api.unsubscribeInfo(id).then((o) => live && setOffer(o), () => {}); // sem rede: sem botão
    return () => { live = false; };
  }, [id]);
  if (!offer) return null;
  const mailto = offer.mailto?.slice(7).split("?")[0] ?? "";
  const run = async (method: "one-click" | "mailto") => {
    setBusy(true);
    try {
      await api.cancelSubscription(id, method);
      toast(method === "mailto" ? "Pedido de cancelamento enviado" : "Inscrição cancelada", "success");
      setOffer(null);
    } catch (e) {
      toast(`Não foi possível cancelar a inscrição: ${String(e)}`, "error");
    } finally {
      setBusy(false);
    }
  };
  const start = () => {
    if (offer.one_click) void run("one-click");
    else if (offer.url) openLink(offer.url);
    else setConfirm(true);
  };
  return (
    <div className="unsub" role="status">
      {confirm ? (
        <>
          <span>Enviar um email de cancelamento para {mailto}?</span>
          <span className="unsub-actions">
            <button type="button" className="btn" disabled={busy} onClick={() => void run("mailto")} autoFocus>Enviar</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setConfirm(false)}>Cancelar</button>
          </span>
        </>
      ) : (
        <>
          <span>Esta mensagem vem de uma lista de envio.</span>
          <button type="button" className="btn" disabled={busy} onClick={start}>Cancelar inscrição</button>
        </>
      )}
    </div>
  );
}

function MessageView({ d, fold, p }: { d: MessageDetail; fold: boolean; p: ReaderPaneProps }) {
  const fromAddr = addrOf(d.from_addr);
  const remote = p.imagesOk.has(d.id) || p.imagesFrom.has(fromAddr);
  const bannerAbove = !remote && !!d.body_html && hasRemoteImages(d.body_html);
  const hasHtml = !!d.body_html || !!d.extras?.inner?.some((m) => m.body_html);
  const suspicious = d.role === "junk" ? null : suspiciousSender(d.from_name, d.from_addr, d.reply_addr);
  const sender = d.from_name ? `${d.from_name} <${d.from_addr}>` : d.from_addr;
  const tr = useTranslation(d);
  const html = d.body_html && (
    <>
      {bannerAbove && (
        <div className="img-banner" role="status">
          <span>Imagens remotas bloqueadas para proteger sua privacidade.</span>
          <span className="img-banner-actions">
            <button type="button" className="btn" onClick={() => p.onShowImages(d.id)}>
              Mostrar imagens
            </button>
            {fromAddr && (
              <button type="button" className="btn" onClick={() => p.onTrustSender(fromAddr)}>
                Sempre mostrar de {fromAddr}
              </button>
            )}
          </span>
        </div>
      )}
      <HtmlBody html={tr.translated?.html ?? d.body_html} remote={remote} onContext={p.onReaderContext} />
    </>
  );
  return (
    <>
      <div className="meta">
        <span className="avatar large" aria-hidden>{(d.from_name || d.from_addr)[0]?.toUpperCase()}</span>
        <div className="meta-id">
          <div className="meta-from"><button type="button" className="contact-link" onClick={(e) => p.onContact(e, sender)}>{d.from_name || d.from_addr}</button></div>
          {d.from_name && <div className="meta-addr">{d.from_addr}</div>}
        </div>
        <time className="meta-date">{fmtLong.format(new Date(d.date * 1000))}</time>
        {hasHtml && !fold && <ZoomControls />}
        {fold ? (
          <button type="button" className="icon-btn expand-btn" onClick={() => p.onToggleThread(d.id)}
            aria-label="Recolher mensagem" title="Recolher">
            <CaretUp size={15} weight="bold" />
          </button>
        ) : (
          <button type="button" className="icon-btn expand-btn" onClick={() => p.onFull(!p.full)}
            aria-label={p.full ? "Sair da tela cheia" : "Expandir mensagem"} title={p.full ? "Voltar (Esc)" : "Expandir (clique duplo na lista)"}>
            {p.full ? <ArrowsIn size={15} weight="bold" /> : <ArrowsOut size={15} weight="bold" />}
          </button>
        )}
      </div>
      <Recipients label="Para" v={d.to_addrs} onContact={p.onContact} />
      <Recipients label="Cc" v={d.cc_addrs} onContact={p.onContact} />
      {suspicious && (
        <div className="img-banner" role="status">
          <span><ShieldWarning size={15} weight="bold" aria-hidden /> {suspicious} Confira antes de clicar em links ou responder.</span>
          <span className="img-banner-actions">
            <button type="button" className="btn" onClick={() => p.onReportPhishing(d)}>Relatar phishing</button>
          </span>
        </div>
      )}
      {!p.threaded && d.id === p.selectedId && p.mobileActions}
      {!fold && <UnsubscribeBar id={d.id} />}
      <ExtrasTop d={d} saving={p.savingAtt} onSave={p.onSaveAttachment} />
      {d.attachments.length > 0 && (
        <Attachments id={d.id} attachments={d.attachments} saving={p.savingAtt} onSave={p.onSaveAttachment} onDrag={p.onDragAttachment} />
      )}
      <TranslateBar t={tr} />
      {d.body_html ? (
        // Traduzido fica à vista: recolhido, o clique em "Traduzir" pareceria não fazer nada.
        repeatsInvite(d) && !tr.translated ? <InviteMail key={d.id}>{html}</InviteMail> : html
      ) : (
        <TextBody key={d.id} text={tr.translated?.text ?? d.body_text} fresh={tr.translated ? null : d.fresh} />
      )}
      <InnerMessages d={d} remote={p.imagesOk.has(d.id)} bannerAbove={bannerAbove} onShowImages={p.onShowImages} onContext={p.onReaderContext} />
    </>
  );
}

export function ReaderPane(p: ReaderPaneProps) {
  return (
    <PageLayout area="reader" as="main" aria-label="Leitura">
        {p.detail ? (
          <article className="message" data-instant={p.viaKeyboard || undefined}
            onContextMenu={(e) => {
              if ((e.target as Element).closest("a, button, input, textarea")) return;
              e.preventDefault();
              p.onReaderContext(e.clientX, e.clientY, window.getSelection()?.toString() ?? "");
            }}>
            <button className="btn ghost small back" onClick={() => p.onBack()}>
              <ArrowLeft size={14} weight="bold" /> {p.full ? "Voltar" : p.folderLabel}
            </button>
            <h1><ImportanceMark value={p.detail.importance} />{p.detail.subject || "(sem assunto)"}</h1>
            {p.threaded && p.mobileActions}
            {p.threaded && (
              <div className="thread-bar">
                <button type="button" className="btn ghost small" aria-pressed={p.bubbles} onClick={() => p.onBubbles(!p.bubbles)}
                  title="Mostrar só o texto novo de cada mensagem, sem citações e assinaturas repetidas">
                  <ChatsCircle size={14} weight={p.bubbles ? "fill" : "bold"} aria-hidden /> Só o texto novo
                </button>
              </div>
            )}
            {p.bubbles ? (
              <Bubbles thread={p.thread} current={p.detail} bodies={p.bodies} own={p.own} onContact={p.onContact} onSaveAttachment={p.onSaveAttachment} savingAtt={p.savingAtt}
                imagesOk={p.imagesOk} onShowImages={p.onShowImages} onContext={p.onReaderContext}
                onDragAttachment={p.onDragAttachment} onOriginal={p.onOriginal} />
            ) : p.threaded ? (
              <div className="thread">
                {p.thread.map((t) => {
                  const d = t.id === p.detail!.id ? p.detail : p.bodies[t.id];
                  if (d && (t.id === p.detail!.id || p.expanded.has(t.id))) {
                    return <section key={t.id} id={`msg-${t.id}`} className="thread-msg" data-current={t.id === p.detail!.id || undefined}><MessageView d={d} fold={t.id !== p.detail!.id} p={p} /></section>;
                  }
                  return (
                    <button key={t.id} type="button" className="thread-fold" data-unread={!t.seen || undefined} aria-expanded="false"
                      onClick={() => p.onToggleThread(t.id)}>
                      <span className="avatar" aria-hidden>{(t.from_name || t.from_addr)[0]?.toUpperCase()}</span>
                      <span className="fold-from">{t.from_name || t.from_addr}</span>
                      <span className="fold-snip">{t.snippet}</span>
                      <time className="fold-date">{shortDate(t.date)}</time>
                    </button>
                  );
                })}
              </div>
            ) : <MessageView d={p.detail} fold={false} p={p} />}
          </article>
        ) : p.error ? (
          <div className="reader-empty reader-error" role="alert">
            <button className="btn ghost small back" onClick={() => p.onBack()}>
              <ArrowLeft size={14} weight="bold" /> {p.full ? "Voltar" : p.folderLabel}
            </button>
            {p.error.startsWith("Sem conexão") ? <WifiSlash size={32} weight="duotone" aria-hidden /> : <WarningCircle size={32} weight="duotone" aria-hidden />}
            <h2>Não foi possível abrir a mensagem</h2>
            <p>{p.error}</p>
            <button type="button" className="btn" onClick={() => p.onRetry()} autoFocus>Tentar de novo</button>
          </div>
        ) : p.opening ? (
          <Opening key={p.selectedId} />
        ) : (
          <div className="reader-empty">
            <p>{p.hasMessages ? "Selecione uma mensagem" : ""}</p>
          </div>
        )}
      {p.children}
    </PageLayout>
  );
}
