// Triagem em cartões: a Caixa de entrada um email por vez. Esquerda arquiva, direita adia, cima responde, baixo pula.
// O cartão é movido direto no DOM durante o arrasto (sem re-render a cada pixel); ao soltar, a pilha anda na hora e um
// "fantasma" do cartão termina o voo por cima, então o próximo já aceita gesto enquanto o anterior sai.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from "react";
import { Archive, ArrowBendUpLeft, ArrowCounterClockwise, Cards, Clock, PaperPlaneTilt, SkipForward, X } from "@phosphor-icons/react";
import type { MessageSummary } from "./api";
import type { ListRow } from "./MessageList";
import { shortDate } from "./dates";
import { whenLabel, type WhenPreset } from "./when";
import { DIR_OF, MOVE_OF, deckOf, dirOf, progress, pull, releaseDir, reopen, revisit, settle, skipped, triageKey, unsettle, type Deck, type TriageDir, type TriageMove } from "./triage";
import { isTyping } from "./shortcuts";
import "./triage.css";

/** Desfaz a ação de um gesto (devolve à Entrada, tira o adiamento). */
export type Revert = () => void | Promise<void>;

interface Props {
  /** Retrato da lista na hora de abrir (aba e conversas como na lista). */
  rows: ListRow[];
  acct: (id: string) => { label: string; color?: string } | undefined;
  multi: boolean;
  presets: () => WhenPreset[];
  /** `fail` roda se o servidor recusar depois (às vezes segundos depois): o cartão volta à pilha. */
  onArchive: (row: ListRow, fail: () => void) => Revert | undefined;
  onSnooze: (row: ListRow, at: number, fail: () => void) => Revert | undefined;
  /** Envia a resposta e arquiva; rejeita com o motivo (o texto continua no campo). */
  onQuickReply: (row: ListRow, text: string, fail: () => void) => Promise<Revert | undefined>;
  onFullReply: (row: ListRow) => void;
  onClose: () => void;
}

const LABEL: Record<TriageMove, string> = { archive: "Arquivar", snooze: "Adiar", reply: "Responder", skip: "Pular" };
const DONE: Record<TriageMove, string> = { archive: "Arquivada", snooze: "Adiada", reply: "Respondida", skip: "Pulada" };
const KEY: Record<TriageMove, string> = { archive: "←", snooze: "→", reply: "↑", skip: "↓" };
const ICON = { archive: Archive, snooze: Clock, reply: ArrowBendUpLeft, skip: SkipForward };
const TINTS = ["blue", "green", "purple", "orange"] as const;

/** Cor estável por remetente. */
const tintOf = (addr: string) => TINTS[[...addr].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TINTS.length];
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Ghost { row: ListRow; dir: TriageDir; key: number; x: number; y: number }

export function CardTriage(p: Props) {
  const [deck, setDeck] = useState<Deck<ListRow>>(() => deckOf(p.rows));
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const [enter, setEnter] = useState<{ dir: TriageDir; key: number } | null>(null);
  const [picking, setPicking] = useState(false);
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState("");
  const reverts = useRef(new Map<number, Revert | undefined>());
  const stage = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const seq = useRef(0);
  const drag = useRef<{ id: number; x: number; y: number; dx: number; dy: number; t: number; vx: number; vy: number } | null>(null);

  const top = deck.queue[0];
  const { left, handled, ratio } = progress(deck);
  const counts = useMemo(() => {
    const c: Record<TriageMove, number> = { archive: 0, snooze: 0, reply: 0, skip: 0 };
    deck.done.forEach((d) => c[d.move]++);
    return c;
  }, [deck.done]);
  const presets = useMemo(() => (picking ? p.presets() : []), [picking]);

  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => { if (replying) field.current?.focus(); }, [replying]);

  /** Tira o cartão da vez com o gesto; `from` é onde o arrasto parou (o voo continua dali). */
  function commit(move: TriageMove, revert?: Revert, from = { x: 0, y: 0 }) {
    if (!top) return;
    reverts.current.set(top.head.id, revert);
    setDeck((d) => settle(d, move));
    if (!reduced()) setGhosts((g) => [...g, { row: top, dir: DIR_OF[move], key: ++seq.current, ...from }]);
    setEnter(null);
    setPicking(false);
    setReplying(false);
    setText("");
    setSaid(`${DONE[move]}. ${left - 1 > 0 ? `Faltam ${left - 1}.` : "Fim da pilha."}`);
    box.current?.focus();
  }

  /** O servidor recusou um gesto já contado: o cartão volta ao topo (o App já mostrou o erro). */
  function failed(row: ListRow, move: TriageMove) {
    return () => {
      reverts.current.delete(row.head.id);
      setDeck((d) => reopen(d, (r) => r.head.id === row.head.id));
      setSaid(`Não deu para ${LABEL[move].toLowerCase()}: o email voltou para a pilha.`);
    };
  }

  function act(move: TriageMove, from?: { x: number; y: number }) {
    if (!top || sending) return;
    if (move === "archive") return commit("archive", p.onArchive(top, failed(top, "archive")), from);
    if (move === "skip") return commit("skip", undefined, from);
    spring();
    if (move === "snooze") { setReplying(false); setPicking(true); return; }
    setPicking(false);
    setReplying(true);
  }

  function snoozeAt(at: number) {
    if (!top) return;
    // Sem revert = não adiou (horário já passou, com o aviso do App): o cartão fica.
    const revert = p.onSnooze(top, at, failed(top, "snooze"));
    if (revert) commit("snooze", revert, { x: 40, y: 0 });
  }

  async function sendReply() {
    if (!top || sending || !text.trim()) return;
    setSending(true);
    try {
      const revert = await p.onQuickReply(top, text.trim(), failed(top, "archive"));
      commit("reply", revert, { x: 0, y: -40 });
    } catch {
      // O aviso de erro sai pelo App; o texto continua no campo.
    } finally {
      setSending(false);
    }
  }

  function fullReply() {
    if (!top) return;
    p.onFullReply(top);
    commit("reply");
  }

  async function undo() {
    if (sending) return;
    const { deck: back, last } = unsettle(deck);
    if (!last) return;
    setDeck(back);
    setPicking(false);
    setReplying(false);
    setEnter({ dir: DIR_OF[last.move], key: ++seq.current });
    setSaid(`Desfeito: ${LABEL[last.move].toLowerCase()}. Faltam ${back.queue.length}.`);
    const revert = reverts.current.get(last.item.head.id);
    reverts.current.delete(last.item.head.id);
    await revert?.();
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Teclas de fora da triagem (o Composer do "Editor completo", um menu) não são dela.
      const t = e.target;
      if (t instanceof Node && t !== document.body && box.current && !box.current.contains(t)) return;
      const typing = isTyping(t);
      if (picking) {
        if (e.key === "Escape" || e.key === "ArrowLeft") { e.preventDefault(); setPicking(false); return; }
        const i = e.key === "Enter" || e.key === "ArrowRight" ? 0 : Number(e.key) - 1;
        if (presets[i]) { e.preventDefault(); snoozeAt(presets[i].at); }
        return;
      }
      const k = triageKey(e, typing);
      if (!k) return;
      e.preventDefault();
      e.stopPropagation();
      if (k === "close") { if (replying) { setReplying(false); box.current?.focus(); } else p.onClose(); return; }
      if (k === "send") return void sendReply();
      if (k === "undo") return void undo();
      if (!top) return;
      act(k);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  // ---- Arrasto (mouse e toque) ----
  const paint = (dx: number, dy: number) => {
    const el = card.current, st = stage.current;
    if (!el || !st) return;
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0) rotate(${dx * 0.05}deg)`;
    const dir = dirOf(dx, dy, 12);
    st.style.setProperty("--pull", String(dir ? pull(dx, dy) : 0));
    if (dir) st.dataset.dir = dir; else delete st.dataset.dir;
  };
  function spring() {
    const el = card.current, st = stage.current;
    if (!el || !st) return;
    el.dataset.spring = "";
    el.style.transform = "";
    st.style.setProperty("--pull", "0");
    delete st.dataset.dir;
    window.setTimeout(() => { delete el.dataset.spring; }, 420);
  }
  const onDown = (e: RPointerEvent<HTMLElement>) => {
    if (replying || picking || e.button !== 0 || (e.target as Element).closest("button, a, textarea")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    delete e.currentTarget.dataset.spring;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, t: performance.now(), vx: 0, vy: 0 };
  };
  const onMove = (e: RPointerEvent<HTMLElement>) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    const now = performance.now();
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    const dt = Math.max(1, now - g.t);
    // Velocidade suavizada: o "peteleco" vale pela rapidez dos últimos movimentos, não pela média do arrasto.
    g.vx = 0.7 * ((dx - g.dx) / dt) + 0.3 * g.vx;
    g.vy = 0.7 * ((dy - g.dy) / dt) + 0.3 * g.vy;
    g.dx = dx; g.dy = dy; g.t = now;
    paint(dx, dy);
  };
  const onUp = (e: RPointerEvent<HTMLElement>) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    drag.current = null;
    const dir = releaseDir(g.dx, g.dy, g.vx, g.vy);
    if (!dir) return spring();
    const move = MOVE_OF[dir];
    if (move === "archive" || move === "skip") {
      const from = { x: g.dx, y: g.dy };
      if (card.current) card.current.style.transform = "";
      if (stage.current) { stage.current.style.setProperty("--pull", "0"); delete stage.current.dataset.dir; }
      act(move, from);
    } else act(move);
  };

  const zero = !top;
  const skips = zero ? skipped(deck).length : 0;

  return (
    <div className="triage" role="dialog" aria-modal="true" aria-label="Triagem em cartões" ref={box} tabIndex={-1}>
      <header className="tri-head">
        <div className="tri-title">
          <Cards size={18} weight="duotone" aria-hidden />
          <h2>Triagem</h2>
        </div>
        <div className="tri-meter" aria-hidden={zero}>
          <span className="tri-left"><b>{left}</b> {left === 1 ? "falta" : "faltam"}</span>
          <span className="tri-bar" role="progressbar" aria-label="Progresso da triagem" aria-valuemin={0} aria-valuemax={deck.total} aria-valuenow={handled}>
            <span style={{ transform: `scaleX(${ratio})` }} />
          </span>
          <span className="tri-of">{handled}/{deck.total}</span>
        </div>
        <button type="button" className="icon-btn tri-x" onClick={p.onClose} aria-label="Fechar a triagem" title="Fechar (Esc)"><X size={18} /></button>
      </header>

      <div className="tri-stage" ref={stage} data-busy={replying || picking ? "" : undefined}>
        <div className="tri-pile">
          {!zero && (["left", "right", "up", "down"] as const).map((d) => {
            const move = MOVE_OF[d];
            const Icon = ICON[move];
            return <span key={d} className="tri-hint" data-at={d} data-move={move} aria-hidden><Icon size={16} weight="bold" />{LABEL[move]}<kbd>{KEY[move]}</kbd></span>;
          })}

          {deck.queue.slice(1, 3).reverse().map((r, i, a) => (
            <article key={r.head.id} className="tri-card" data-depth={a.length - i} aria-hidden><Face row={r} acct={p.acct} multi={p.multi} /></article>
          ))}
          {top && (
            <article key={`${top.head.id}:${enter?.key ?? 0}`} ref={card} className="tri-card" data-depth="0" data-enter={enter?.dir}
              data-replying={replying ? "" : undefined} aria-label={`${top.head.from_name || top.head.from_addr}: ${top.head.subject || "(sem assunto)"}`}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; spring(); }}>
              {(["archive", "snooze", "reply", "skip"] as const).map((m) => <span key={m} className="tri-stamp" data-move={m} aria-hidden>{LABEL[m]}</span>)}
              <Face row={top} acct={p.acct} multi={p.multi} full />
              {replying && (
                <form className="tri-reply" onSubmit={(e) => { e.preventDefault(); void sendReply(); }}>
                  <label htmlFor="tri-reply-text" className="tri-reply-to">Responder a <b>{top.head.from_name || top.head.from_addr}</b></label>
                  <textarea id="tri-reply-text" ref={field} value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder="Escreva uma resposta curta…" disabled={sending} />
                  <div className="tri-reply-row">
                    <button type="button" className="btn small ghost" onClick={() => { setReplying(false); box.current?.focus(); }}>Cancelar</button>
                    <button type="button" className="btn small ghost" onClick={fullReply}>Editor completo</button>
                    <button type="submit" className="btn small primary" disabled={!text.trim() || sending}>
                      <PaperPlaneTilt size={14} weight="bold" aria-hidden />{sending ? "Enviando…" : "Enviar e arquivar"}<kbd>Ctrl ↵</kbd>
                    </button>
                  </div>
                </form>
              )}
              {picking && (
                <div className="tri-pick" role="group" aria-label="Adiar até">
                  <span className="tri-pick-title"><Clock size={14} weight="bold" aria-hidden /> Adiar até…</span>
                  {presets.map((s, i) => (
                    <button key={s.key} type="button" className="tri-chip" onClick={() => snoozeAt(s.at)} autoFocus={i === 0}>
                      <kbd>{i + 1}</kbd><span><b>{s.label}</b><small>{whenLabel(s.at)}</small></span>
                    </button>
                  ))}
                  <button type="button" className="tri-chip quiet" onClick={() => setPicking(false)}><kbd>Esc</kbd><span>Voltar</span></button>
                </div>
              )}
            </article>
          )}
          {ghosts.map((g) => (
            <article key={g.key} className="tri-card tri-ghost" data-fly={g.dir} aria-hidden
              style={{ "--x0": `${g.x}px`, "--y0": `${g.y}px`, "--r0": `${g.x * 0.05}deg` } as CSSProperties}
              onAnimationEnd={() => setGhosts((l) => l.filter((x) => x.key !== g.key))}>
              <span className="tri-stamp" data-move={MOVE_OF[g.dir]} data-on="">{LABEL[MOVE_OF[g.dir]]}</span>
              <Face row={g.row} acct={p.acct} multi={p.multi} full />
            </article>
          ))}
          {zero && <Zero counts={counts} total={deck.total} skips={skips} onRevisit={() => { reverts.current.clear(); setDeck((d) => revisit(d)); }} onClose={p.onClose} />}
        </div>
      </div>

      <footer className="tri-actions" aria-label="Ações do cartão">
        {(["archive", "skip"] as const).map((m) => <Action key={m} move={m} disabled={zero || sending} onClick={() => act(m)} />)}
        <button type="button" className="tri-act undo" onClick={() => void undo()} disabled={!deck.done.length || sending} title="Desfazer o último gesto (Z)">
          <ArrowCounterClockwise size={18} weight="bold" aria-hidden /><span>Desfazer</span><kbd>Z</kbd>
        </button>
        {(["reply", "snooze"] as const).map((m) => <Action key={m} move={m} disabled={zero || sending} onClick={() => act(m)} />)}
      </footer>
      <p className="sr-only" aria-live="polite">{said}</p>
    </div>
  );
}

function Action({ move, disabled, onClick }: { move: TriageMove; disabled: boolean; onClick: () => void }) {
  const Icon = ICON[move];
  return (
    <button type="button" className="tri-act" data-move={move} onClick={onClick} disabled={disabled} title={`${LABEL[move]} (${KEY[move]})`}>
      <Icon size={20} weight="bold" aria-hidden /><span>{LABEL[move]}</span><kbd>{KEY[move]}</kbd>
    </button>
  );
}

function Face({ row, acct, multi, full }: { row: ListRow; acct: Props["acct"]; multi: boolean; full?: boolean }) {
  const m: MessageSummary = row.head;
  const who = m.from_name || m.from_addr;
  const a = multi ? acct(m.account) : undefined;
  return (
    <div className="tri-face">
      <div className="tri-from">
        <span className="avatar tri-avatar" data-color={tintOf(m.from_addr)} aria-hidden>{who[0]?.toUpperCase()}</span>
        <span className="tri-who">
          <b>{who}</b>
          {m.from_name && <small>{m.from_addr}</small>}
        </span>
        <time className="tri-date" dateTime={new Date(m.date * 1000).toISOString()}>{shortDate(m.date)}</time>
      </div>
      <h3 className="tri-subject">{m.subject || "(sem assunto)"}</h3>
      {full && <p className="tri-snippet">{m.snippet || "Sem prévia do texto."}</p>}
      {full && (
        <div className="tri-tags">
          {!m.seen && <span className="tri-tag new">Não lida</span>}
          {row.members.length > 1 && <span className="tri-tag">{row.members.length} na conversa</span>}
          {m.importance === 1 && <span className="tri-tag hot">Importante</span>}
          {m.flagged && <span className="tri-tag">Com estrela</span>}
          {a && <span className="tri-tag acct" data-acct-color={a.color}><span className="acct-dot" aria-hidden />{a.label}</span>}
        </div>
      )}
    </div>
  );
}

function Zero({ counts, total, skips, onRevisit, onClose }: { counts: Record<TriageMove, number>; total: number; skips: number; onRevisit: () => void; onClose: () => void }) {
  const clean = skips === 0;
  const parts = (["archive", "snooze", "reply"] as const).filter((k) => counts[k]).map((k) => `${counts[k]} ${DONE[k].toLowerCase()}${counts[k] > 1 ? "s" : ""}`);
  return (
    <section className="tri-zero" data-clean={clean ? "" : undefined} aria-live="polite">
      <svg className="tri-zero-art" viewBox="0 0 120 120" aria-hidden>
        <circle className="ring r3" cx="60" cy="60" r="54" />
        <circle className="ring r2" cx="60" cy="60" r="40" />
        <circle className="ring r1" cx="60" cy="60" r="26" />
        {clean ? <path className="tick" d="M47 61 l9 9 l18 -20" /> : <path className="tick" d="M46 60 h28 M60 46 v28" transform="rotate(45 60 60)" />}
      </svg>
      <h3>{clean ? "Caixa zerada" : "Fim da pilha"}</h3>
      <p>
        {total === 0 ? "Nada na Caixa de entrada para triar." : clean ? "Nenhum email esperando por você." : `${skips} ${skips === 1 ? "ficou pulado" : "ficaram pulados"} na Caixa de entrada.`}
        {parts.length > 0 && <><br /><span className="tri-zero-sum">{parts.join(" · ")}</span></>}
      </p>
      <div className="tri-zero-row">
        {!clean && <button type="button" className="btn small" onClick={onRevisit}>Rever {skips === 1 ? "o pulado" : `os ${skips} pulados`}</button>}
        <button type="button" className="btn small primary" onClick={onClose} autoFocus>Voltar à caixa</button>
      </div>
    </section>
  );
}
