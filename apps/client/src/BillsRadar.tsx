// Radar de contas: faixa no topo da lista com os boletos, faturas e Pix achados nos e-mails (núcleo: `mail_core::radar`).
// Fechada, diz quanto vence na semana; aberta, lista as contas com as ações. Sem contas abertas, não aparece.
import { useCallback, useEffect, useState } from "react";
import { ArrowSquareOut, CaretDown, CaretRight, Check, Copy, EyeSlash, QrCode, Receipt, Wallet } from "@phosphor-icons/react";
import { api } from "./api";
import { copyText } from "./format";
import { toast } from "./toast";
import { bannerText, billTitle, brl, daysUntil, dueLabel, formatCode, todayIso, type Bill, type Radar } from "./radar";

const OPEN_KEY = "posta.radar.open";

function readOpen(): boolean {
  try { return localStorage.getItem(OPEN_KEY) === "1"; } catch { return false; }
}

function kindLabel(b: Bill): string {
  if (b.kind === "pix") return "Pix";
  if (b.kind === "convenio") return "Conta de consumo";
  return b.bank_name ? `Boleto ${b.bank_name}` : "Boleto";
}

interface Props {
  /** Muda quando chega e-mail: recarrega. */
  refreshKey: number;
  onOpen: (messageId: number) => void;
}

export function BillsRadar({ refreshKey, onOpen }: Props) {
  const [radar, setRadar] = useState<Radar | null>(null);
  const [open, setOpen] = useState(readOpen);
  const [laterOpen, setLaterOpen] = useState(false);
  const [sending, setSending] = useState<number | null>(null);

  const load = useCallback(() => { api.radarBills().then(setRadar).catch(() => {}); }, []);
  useEffect(load, [load, refreshKey]);

  if (!radar || radar.week.length + radar.later.length === 0) return null;

  const today = todayIso();
  const late = radar.week.filter((b) => b.due && daysUntil(b.due, today) < 0).length;
  const toggle = () => {
    setOpen(!open);
    try { localStorage.setItem(OPEN_KEY, open ? "0" : "1"); } catch { /* sem armazenamento: só nesta visita */ }
  };

  // Depois de cada ação o radar é relido do banco local (consulta de milissegundos): sem estado duplicado aqui.
  const settle = (b: Bill, status: "paga" | "ignorada") => {
    api.radarSetStatus(b.id, status).then(() => {
      load();
      toast(status === "paga" ? "Conta marcada como paga" : "Conta ignorada", "success", {
        action: { label: "Desfazer", onClick: () => { api.radarSetStatus(b.id, "aberta").then(load).catch((e) => toast(`${e}`, "error")); } },
      });
    }).catch((e) => toast(`${e}`, "error"));
  };

  const copy = (text: string, what: string) => {
    copyText(text).then(() => toast(`${what} copiado`, "success"), () => toast("Não consegui copiar", "error"));
  };

  const sendCash = (b: Bill) => {
    setSending(b.id);
    api.radarSendCash(b.id).then((r) => {
      load();
      toast(r.simulated ? "Enviada ao RenanCash (simulado: nada foi gravado lá)" : "Enviada ao RenanCash", "success");
    }).catch((e) => toast(`${e}`, "error")).finally(() => setSending(null));
  };

  const row = (b: Bill) => {
    const due = dueLabel(b.due, today);
    const isPix = b.kind === "pix";
    const { pix, message } = b;
    const simulated = b.cash_ref?.startsWith("sim-");
    return (
      <li key={b.id} className="bill">
        <div className="bill-main">
          <span className="bill-title">{billTitle(b)}</span>
          <span className="bill-amount">{b.amount === null ? "Sem valor" : brl(b.amount)}</span>
        </div>
        <div className="bill-sub">
          <span className="bill-due" data-tone={due.tone}>{due.text}</span>
          <span>{kindLabel(b)}{pix && !isPix ? " · tem Pix" : ""}</span>
          {b.payee && <span className="bill-from">de {b.from_name || b.from_addr}</span>}
        </div>
        <code className="bill-code" title={b.code}>{formatCode(b.kind, b.code)}</code>
        <div className="bill-actions">
          <button type="button" className="btn small primary" onClick={() => copy(b.code, isPix ? "Pix copia e cola" : "Código")}>
            {isPix ? <QrCode size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
            {isPix ? "Copiar Pix" : "Copiar código"}
          </button>
          {pix && !isPix && (
            <button type="button" className="btn small" onClick={() => copy(pix, "Pix copia e cola")}><QrCode size={14} aria-hidden />Copiar Pix</button>
          )}
          <button type="button" className="btn small" onClick={() => settle(b, "paga")}><Check size={14} aria-hidden />Pago</button>
          <button type="button" className="btn small" onClick={() => settle(b, "ignorada")}><EyeSlash size={14} aria-hidden />Ignorar</button>
          {b.cash_ref ? (
            <span className="bill-cash"><Wallet size={14} aria-hidden />No RenanCash{simulated ? " · simulado" : ""}</span>
          ) : (
            <button type="button" className="btn small" disabled={sending === b.id} onClick={() => sendCash(b)} title="Mandar para o RenanCash como conta a pagar">
              <Wallet size={14} aria-hidden />{sending === b.id ? "Enviando…" : "Para o RenanCash"}
            </button>
          )}
          {message !== null && (
            <button type="button" className="btn small ghost" onClick={() => onOpen(message)} title="Abrir o e-mail de origem">
              <ArrowSquareOut size={14} aria-hidden />E-mail
            </button>
          )}
        </div>
      </li>
    );
  };

  const { label, value } = bannerText(radar);

  return (
    <section className="radar" aria-label="Contas a pagar">
      <button type="button" className="radar-bar" aria-expanded={open} aria-controls="radar-panel" onClick={toggle} title={`${label} · ${value}`}>
        <Receipt size={16} weight="duotone" aria-hidden />
        <span className="radar-text">{label}</span>
        <span className="radar-total">{value}</span>
        {late > 0 && <span className="radar-chip">{late === 1 ? "1 vencida" : `${late} vencidas`}</span>}
        {open ? <CaretDown size={12} weight="bold" aria-hidden /> : <CaretRight size={12} weight="bold" aria-hidden />}
      </button>
      {open && (
        <div id="radar-panel" className="radar-panel">
          {radar.week.length > 0 && <ul className="plain-list bills" aria-label="Esta semana">{radar.week.map(row)}</ul>}
          {radar.later.length > 0 && (
            <>
              <button type="button" className="radar-later" aria-expanded={laterOpen} aria-controls="radar-later" onClick={() => setLaterOpen((o) => !o)}>
                {laterOpen ? <CaretDown size={12} weight="bold" aria-hidden /> : <CaretRight size={12} weight="bold" aria-hidden />}
                Depois · {radar.later.length} · {brl(radar.later_total)}
              </button>
              {laterOpen && <ul id="radar-later" className="plain-list bills" aria-label="Depois">{radar.later.map(row)}</ul>}
            </>
          )}
          <p className="radar-note">Detectado nos e-mails. Confira o beneficiário no app do banco antes de pagar.</p>
        </div>
      )}
    </section>
  );
}
