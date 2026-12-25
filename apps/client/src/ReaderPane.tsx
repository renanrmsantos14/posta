// Painel de leitura: cabeçalho, destinatários (com cartão de contato), anexos, corpo (HtmlBody) e a conversa dobrável.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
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
import { api, type Attachment, type MessageDetail, type MessageSummary, type Unsubscribe, type Category } from "./api";
import { CategoryDot } from "./Categories";
import { ImportanceMark } from "./ImportanceMark";
import { Bubbles } from "./Bubbles";
import { Attachments } from "./Attachments";
import { ReaderSkeleton } from "./Skeletons";
import { landTitle } from "./motion";
import { toast } from "./toast";
import { useTranslation } from "./translate/useTranslation";
import { TranslateBar } from "./translate/TranslateBar";

export const splitAddrs = (v: string) => v.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => x.trim()).filter(Boolean);

export interface ReaderPaneProps {
  /** Mensagem aberta (já filtrada pela seleção); null: nada aberto (vazio, erro ou, com `opening`, o artigo em espera). */
  detail: MessageDetail | null;
  /** Motivo de a mensagem selecionada não ter aberto; mostra um estado vazio com "Tentar de novo". */
  error: string | null;
  /** A mensagem selecionada ainda está sendo aberta (busca do corpo no servidor). */
  opening: boolean;
  /** Resumo da linha selecionada: enquanto o corpo não chega, o leitor já mostra o assunto e o remetente que a lista conhece. */
  preview?: MessageSummary;
  onRetry: () => void;
  selectedId: number | null;
  threaded: boolean;
  thread: MessageSummary[];
  bodies: Record<number, MessageDetail>;
  expanded: Set<number>;
  /** Conversa em bolhas (só o texto novo); só vale com `threaded`, e o interruptor é por conversa. */
  bubbles: boolean;
  /** Categoria da mensagem aberta, para a linha de contagem da conversa. */
  category?: Category;
  onBubbles: (on: boolean) => void;
  /** "Ver original" numa bolha: desliga as bolhas e abre essa mensagem na conversa completa. */
  onOriginal: (id: number) => void;
  /** Meus endereços (contas e aliases, minúsculos), para alinhar minhas bolhas à direita. */
  own: Set<string>;
  full: boolean;
  /** A mensagem entrou seca (o App decide): troca o conteúdo sem animação. */
  instant: boolean;
  /** A folha do leitor está aberta (no celular ela fecha sem trocar a seleção). */
  open: boolean;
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

/**
 * Cabeçalho e corpo de uma mensagem. Com `d` nulo o corpo ainda está chegando: o remetente vem de `p.preview` e o corpo é
 * fantasma. É o mesmo componente nos dois estados para o cabeçalho ser o mesmo nó (não pisca quando o corpo chega).
 */
function MessageView({ d, fold, p }: { d: MessageDetail | null; fold: boolean; p: ReaderPaneProps }) {
  const who = d ?? p.preview;
  const hasHtml = !!d && (!!d.body_html || !!d.extras?.inner?.some((m) => m.body_html));
  return (
    <>
      <div className="meta">
        {who ? (
          <>
            <span className="avatar large" aria-hidden>{(who.from_name || who.from_addr)[0]?.toUpperCase()}</span>
            <div className="meta-id">
              <div className="meta-from">
                <button type="button" className="contact-link" onClick={(e) => p.onContact(e, who.from_name ? `${who.from_name} <${who.from_addr}>` : who.from_addr)}>{who.from_name || who.from_addr}</button>
              </div>
              {who.from_name && <div className="meta-addr">{who.from_addr}</div>}
            </div>
            <time className="meta-date">{fmtLong.format(new Date(who.date * 1000))}</time>
          </>
        ) : (
          <>
            <span className="skel skel-avatar" />
            <span className="skel skel-sender" />
          </>
        )}
        {hasHtml && !fold && <ZoomControls />}
        {fold ? d && (
          <button type="button" className="icon-btn expand-btn" onClick={() => p.onToggleThread(d.id)}
            aria-label="Recolher mensagem" title="Recolher">
            <CaretUp size={15} weight="bold" />
          </button>
        ) : who && (
          <button type="button" className="icon-btn expand-btn" onClick={() => p.onFull(!p.full)}
            aria-label={p.full ? "Sair da tela cheia" : "Expandir mensagem"} title={p.full ? "Voltar (Esc)" : "Expandir (clique duplo na lista)"}>
            {p.full ? <ArrowsIn size={15} weight="bold" /> : <ArrowsOut size={15} weight="bold" />}
          </button>
        )}
      </div>
      {d ? <MessageBody d={d} fold={fold} p={p} /> : <ReaderSkeleton />}
    </>
  );
}

function MessageBody({ d, fold, p }: { d: MessageDetail; fold: boolean; p: ReaderPaneProps }) {
  const fromAddr = addrOf(d.from_addr);
  const remote = p.imagesOk.has(d.id) || p.imagesFrom.has(fromAddr);
  const bannerAbove = !remote && !!d.body_html && hasRemoteImages(d.body_html);
  const suspicious = d.role === "junk" ? null : suspiciousSender(d.from_name, d.from_addr, d.reply_addr);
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
  /**
   * Abrindo: o artigo já entra com o que a linha sabe, e é o mesmo nó quando o corpo chega (o título não pula). Animado,
   * cada e-mail aberto é um artigo novo (a `key`), para o conteúdo entrar atrás do título toda vez; seco (`instant`, que o
   * App decide), o artigo é reaproveitado.
   */
  const pending = !p.detail && !p.error && p.opening;
  const head = p.detail ?? p.preview;
  const title = useRef<HTMLHeadingElement>(null);
  // Conversa à espera do corpo: os outros cartões do fio (que o banco local já deu) entram no lugar. Quando o corpo chega o
  // fio é o mesmo nó: o remetente não salta nem repete a entrada. Sem corpo, `p.threaded` e `p.bubbles` ainda falam da
  // mensagem anterior: o que vale é o fio já ser o da selecionada.
  const asThread = p.detail ? p.threaded : pending && p.thread.length > 1 && p.thread.some((t) => t.id === p.selectedId);
  const currentId = p.detail?.id ?? p.selectedId;
  // A seleção mudou (ou a folha do celular reabriu na mesma mensagem) e o título já está desenhado, aberto ou ainda abrindo:
  // é a hora de o assunto pousar nele. Sem o assunto na tela (abrindo sem a linha na lista), não há onde pousar. A tela cheia
  // também passa por aqui: o clique duplo expande a mensagem no meio do voo, e o voo em curso pousaria no lugar antigo do título.
  useLayoutEffect(() => landTitle(head ? title.current : null), [p.selectedId, p.open, p.full]);
  return (
    <PageLayout area="reader" as="main" aria-label="Leitura">
        {p.detail || pending ? (
          <article key={p.instant ? "seco" : p.selectedId} className="message" data-instant={p.instant || undefined} aria-busy={pending || undefined}
            onContextMenu={(e) => {
              if ((e.target as Element).closest("a, button, input, textarea")) return;
              e.preventDefault();
              p.onReaderContext(e.clientX, e.clientY, window.getSelection()?.toString() ?? "");
            }}>
            <button className="btn ghost small back" onClick={() => p.onBack()}>
              <ArrowLeft size={14} weight="bold" /> {p.full ? "Voltar" : p.folderLabel}
            </button>
            <h1 ref={title}>{head ? <><ImportanceMark value={head.importance} />{head.subject || "(sem assunto)"}</> : <span className="skel skel-title" />}</h1>
            {asThread && <>
              {p.mobileActions}
              <div className="thread-bar">
                <span className="thread-count">{p.thread.length} mensagens{p.category && <> · <CategoryDot color={p.category.color} /> {p.category.name}</>}</span>
                <button type="button" className="btn ghost small" aria-pressed={!!p.detail && p.bubbles} disabled={!p.detail} onClick={() => p.onBubbles(!p.bubbles)}
                  title="Mostrar só o texto novo de cada mensagem, sem citações e assinaturas repetidas">
                  <ChatsCircle size={14} weight={p.bubbles ? "fill" : "bold"} aria-hidden /> Só o texto novo
                </button>
              </div>
            </>}
            {p.detail && p.bubbles ? (
              <Bubbles thread={p.thread} current={p.detail} bodies={p.bodies} own={p.own} onContact={p.onContact} onSaveAttachment={p.onSaveAttachment} savingAtt={p.savingAtt}
                imagesOk={p.imagesOk} onShowImages={p.onShowImages} onContext={p.onReaderContext}
                onDragAttachment={p.onDragAttachment} onOriginal={p.onOriginal} />
            ) : asThread ? (
              <div className="thread">
                {p.thread.map((t) => {
                  const current = t.id === currentId;
                  const d = current ? p.detail : p.bodies[t.id];
                  if (current || (d && p.expanded.has(t.id))) {
                    return <section key={t.id} id={`msg-${t.id}`} className="thread-msg" data-current={current || undefined}><MessageView d={d ?? null} fold={!current} p={p} /></section>;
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
        ) : (
          <div className="reader-empty">
            <p>{p.hasMessages ? "Selecione uma mensagem" : ""}</p>
          </div>
        )}
      {p.children}
    </PageLayout>
  );
}
