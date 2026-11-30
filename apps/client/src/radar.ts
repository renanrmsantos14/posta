// Radar de contas: tipos do núcleo (`mail_core::radar::db`) e a formatação que a faixa usa.
// Funções puras, testadas em radar.test.mjs.

export type BillKind = "boleto" | "convenio" | "pix";
export type BillStatus = "aberta" | "paga" | "ignorada";

export interface Bill {
  id: number;
  account: string;
  kind: BillKind;
  /** Linha digitável só com dígitos, ou o payload do Pix. */
  code: string;
  /** Pix copia e cola da mesma conta (boleto híbrido). */
  pix: string | null;
  /** Centavos. */
  amount: number | null;
  /** AAAA-MM-DD. */
  due: string | null;
  payee: string | null;
  bank: string | null;
  bank_name: string | null;
  from_name: string;
  from_addr: string;
  subject: string;
  received: number;
  status: BillStatus;
  cash_ref: string | null;
  /** Id local do e-mail de origem. */
  message: number | null;
}

export interface Radar {
  week: Bill[];
  later: Bill[];
  week_total: number;
  later_total: number;
}

export interface CashSent {
  reference: string;
  simulated: boolean;
}

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** 128490 → "R$ 1.284,90" (com espaço comum, não o inseparável do Intl, para caber igual em qualquer fonte). */
export function brl(cents: number): string {
  return BRL.format(cents / 100).replace(/ /g, " ");
}

// Sem import de dates.ts de propósito: este arquivo roda sozinho no `node --test`.
const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });

/** Dia de hoje em São Paulo, AAAA-MM-DD. */
export function todayIso(now = new Date()): string {
  return DAY.format(now);
}

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** Dias até o vencimento (negativo: venceu). */
export function daysUntil(due: string, today: string): number {
  return dayNumber(due) - dayNumber(today);
}

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** "Vence hoje", "Vence amanhã", "Vence sexta, 05/12", "Venceu ontem", "Venceu há 3 dias", "Sem vencimento". */
export function dueLabel(due: string | null, today: string): { text: string; tone: "late" | "soon" | "normal" } {
  if (!due) return { text: "Sem vencimento", tone: "normal" };
  const n = daysUntil(due, today);
  const [, m, d] = due.split("-");
  if (n < 0) return { text: n === -1 ? "Venceu ontem" : `Venceu há ${-n} dias`, tone: "late" };
  if (n === 0) return { text: "Vence hoje", tone: "soon" };
  if (n === 1) return { text: "Vence amanhã", tone: "soon" };
  const wd = WEEKDAYS[new Date(Date.UTC(+due.slice(0, 4), +m - 1, +d)).getUTCDay()];
  return { text: `Vence ${n <= 6 ? `${wd}, ` : ""}${d}/${m}`, tone: n <= 3 ? "soon" : "normal" };
}

/** Linha digitável com a pontuação de costume, só para ler (copiar leva só os dígitos). */
export function formatCode(kind: BillKind, code: string): string {
  if (kind === "boleto" && code.length === 47) {
    const c = code;
    return `${c.slice(0, 5)}.${c.slice(5, 10)} ${c.slice(10, 15)}.${c.slice(15, 21)} ${c.slice(21, 26)}.${c.slice(26, 32)} ${c[32]} ${c.slice(33)}`;
  }
  if (kind === "convenio" && code.length === 48) {
    return [0, 12, 24, 36].map((i) => `${code.slice(i, i + 11)}-${code[i + 11]}`).join(" ");
  }
  // Pix: o começo e o fim bastam para reconhecer.
  return code.length > 44 ? `${code.slice(0, 24)}…${code.slice(-12)}` : code;
}

/** Quem cobra, para a linha principal: o beneficiário escrito no documento ou o remetente. */
export function billTitle(b: Bill): string {
  return b.payee || b.from_name || b.from_addr || "Conta";
}

/** Texto da faixa em duas partes (o valor fica num elemento à parte para nunca ser cortado):
 *  "A pagar esta semana: 3 contas" + "R$ 1.284,90"; sem nada na semana, "Nada a pagar esta semana" + "2 contas depois". */
export function bannerText(r: Radar): { label: string; value: string } {
  // Espaço não separável: o número não fica numa linha e "contas" na outra.
  const contas = (n: number) => (n === 1 ? "1\u00a0conta" : `${n}\u00a0contas`);
  const n = r.week.length;
  if (n === 0) return { label: "Nada a pagar esta semana", value: `${contas(r.later.length)} depois` };
  const semValor = r.week.some((b) => b.amount === null);
  return { label: `A pagar esta semana: ${contas(n)}`, value: `${brl(r.week_total)}${semValor ? " + sem valor" : ""}` };
}
