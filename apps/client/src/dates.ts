// Datas da lista e da leitura (fuso America/Sao_Paulo) e os grupos "Hoje", "Ontem"... dos cabeçalhos.
const TZ = "America/Sao_Paulo";
/** Formatador criado no primeiro uso: construir cada um custa alguns ms, e a abertura do app só precisa de parte deles. */
export function lazyFmt(locale: string, opts: Intl.DateTimeFormatOptions) {
  let f: Intl.DateTimeFormat | undefined;
  return { format: (d: Date) => (f ??= new Intl.DateTimeFormat(locale, { timeZone: TZ, ...opts })).format(d) };
}
const fmtTime = lazyFmt("pt-BR", { hour: "2-digit", minute: "2-digit" });
const fmtDay = lazyFmt("pt-BR", { day: "numeric", month: "short" });
const fmtFull = lazyFmt("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
export const fmtLong = lazyFmt("pt-BR", { dateStyle: "full", timeStyle: "short" });
const dayKey = lazyFmt("en-CA", {});
const monthName = lazyFmt("pt-BR", { month: "long", year: "numeric" });

/** Número do dia (no fuso de SP), para comparar dias inteiros. */
const dayNumber = (d: Date) => Math.floor(Date.parse(dayKey.format(d) + "T00:00:00Z") / 86_400_000);

/** Número do dia por hora cheia (o fuso de SP tem deslocamento em horas inteiras): a lista pede um por linha. */
const dayByHour = new Map<number, number>();
function dayOf(unix: number): number {
  const hour = Math.floor(unix / 3600);
  let n = dayByHour.get(hour);
  if (n === undefined) {
    if (dayByHour.size > 20_000) dayByHour.clear();
    n = dayNumber(new Date(unix * 1000));
    dayByHour.set(hour, n);
  }
  return n;
}

export function shortDate(unix: number) {
  const d = new Date(unix * 1000);
  const now = new Date();
  if (dayOf(unix) === dayOf(now.getTime() / 1000)) return fmtTime.format(d);
  if (d.getFullYear() === now.getFullYear()) return fmtDay.format(d).replace(".", "");
  return fmtFull.format(d);
}
/** Segunda-feira da semana que contém o dia `n` (1970-01-01 foi quinta). */
const weekStart = (n: number) => n - ((n + 3) % 7);

/** "Hoje" e os rótulos já calculados (por hora: o fuso de SP tem deslocamento em horas inteiras). A lista de 50 mil linhas pede um por linha. */
let today = { minute: -1, n: 0, labels: new Map<number, string>() };

/** Grupo da mensagem: Hoje, Ontem, Esta semana, Semana passada ou o mês ("Novembro de 2026"). */
export function dateGroup(unix: number, nowMs = Date.now()): string {
  const minute = Math.floor(nowMs / 60_000);
  if (today.minute !== minute) {
    const n = dayNumber(new Date(nowMs));
    today = { minute, n, labels: today.n === n && today.labels.size < 20_000 ? today.labels : new Map() };
  }
  const hour = Math.floor(unix / 3600);
  const hit = today.labels.get(hour);
  if (hit) return hit;
  const label = groupLabel(unix, today.n);
  today.labels.set(hour, label);
  return label;
}

function groupLabel(unix: number, today: number): string {
  const n = dayOf(unix);
  if (n >= today) return "Hoje";
  if (n === today - 1) return "Ontem";
  const ws = weekStart(today);
  if (n >= ws) return "Esta semana";
  if (n >= ws - 7) return "Semana passada";
  const label = monthName.format(new Date(unix * 1000));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Rodapé da lateral: "Sincronizado às 20:14" (hoje) ou "Sincronizado em 24 de dez., 20:14". Vazio sem sincronização. */
export function syncedLabel(ms: number, nowMs = Date.now()): string {
  if (!ms) return "";
  const d = new Date(ms);
  return dayNumber(d) === dayNumber(new Date(nowMs)) ? `Sincronizado às ${fmtTime.format(d)}` : `Sincronizado em ${fmtDay.format(d)}, ${fmtTime.format(d)}`;
}
