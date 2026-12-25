// Data e hora do convite para a tela. O núcleo entrega a hora de parede do `.ics`; o fuso é resolvido aqui.
import type { Invite, MessageDetail } from "./api";

/** Link de resposta que o Google Agenda põe em todo convite que ele mesmo envia. Com teto: sem ele, um HTML hostil trava a tela. */
const GOOGLE_RSVP = /calendar\.google\.com\/calendar\/[^"'\s<>]{0,200}\baction=RESPOND\b/i;
/** Sinal de que uma pessoa encaminhou ou respondeu: pode haver um recado dela acima do convite. */
const QUOTED = /<blockquote|gmail_quote|divRplyFwdMsg|moz-forward-container/i;
/** O mesmo sinal no assunto: nem todo programa marca o encaminhamento no HTML. */
const RESENT = /^\s*(?:re|res|fwd?|enc|tr)\s*:/i;

/**
 * O corpo é o e-mail automático do Google Agenda, que repete o cartão. Na dúvida, false: o corpo fica à vista.
 * Reunião que se repete ou convite atualizado (`simple` falso) também: o cartão não mostra a repetição nem o recado de quem alterou.
 * Com mensagem encaminhada dentro também é false: a faixa de imagens do corpo vale para ela e não pode ficar recolhida.
 */
export const repeatsInvite = (d: Pick<MessageDetail, "subject" | "body_html" | "extras" | "fresh">): boolean =>
  d.extras?.invite?.method === "REQUEST" && d.extras.invite.simple && !d.extras.inner?.length && d.fresh == null && !RESENT.test(d.subject) &&
  GOOGLE_RSVP.test(d.body_html ?? "") && !QUOTED.test(d.body_html ?? "");

export interface InviteWhen {
  /** Dia do mês e mês abreviado do início, para o destaque do cartão. */
  day: string;
  month: string;
  /** "seg., 28 de dez. de 2026 · 10:00 às 11:00, horário de Brasília". */
  text: string;
}

/** Hora de parede como instante UTC; null quando não é `AAAA-MM-DDTHH:MM:SS`. */
function wall(value: string | null): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)$/.exec(value ?? "");
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}

const format = (timeZone: string | undefined, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("pt-BR", { timeZone, ...options });

/** Instante em que o relógio de `zone` marca a hora de parede `at`. Lança `RangeError` para fuso que o `Intl` não conhece. */
function zoned(at: number, zone: string): number {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
  const offset = (t: number) => {
    const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, +x.value]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t;
  };
  // Duas voltas: a primeira pode cair do outro lado de uma virada de horário de verão.
  return at - offset(at - offset(at));
}

/** Fuso com nome do Windows (convite do Outlook) → IANA, pela tabela `windowsZones` do CLDR. Só os mais comuns; o resto fica com o nome ao lado. */
const WINDOWS_ZONES: Record<string, string> = {
  "E. South America Standard Time": "America/Sao_Paulo",
  "Bahia Standard Time": "America/Bahia",
  "Tocantins Standard Time": "America/Araguaina",
  "Central Brazilian Standard Time": "America/Cuiaba",
  "SA Western Standard Time": "America/La_Paz",
  "SA Eastern Standard Time": "America/Cayenne",
  "SA Pacific Standard Time": "America/Bogota",
  "Argentina Standard Time": "America/Argentina/Buenos_Aires",
  "Montevideo Standard Time": "America/Montevideo",
  "Paraguay Standard Time": "America/Asuncion",
  "Pacific SA Standard Time": "America/Santiago",
  "Venezuela Standard Time": "America/Caracas",
  "Central Standard Time (Mexico)": "America/Mexico_City",
  "Central America Standard Time": "America/Guatemala",
  "Eastern Standard Time": "America/New_York",
  "Central Standard Time": "America/Chicago",
  "Mountain Standard Time": "America/Denver",
  "US Mountain Standard Time": "America/Phoenix",
  "Pacific Standard Time": "America/Los_Angeles",
  "Alaskan Standard Time": "America/Anchorage",
  "Hawaiian Standard Time": "Pacific/Honolulu",
  "Atlantic Standard Time": "America/Halifax",
  "GMT Standard Time": "Europe/London",
  "Greenwich Standard Time": "Atlantic/Reykjavik",
  "W. Europe Standard Time": "Europe/Berlin",
  "Romance Standard Time": "Europe/Paris",
  "Central Europe Standard Time": "Europe/Budapest",
  "Central European Standard Time": "Europe/Warsaw",
  "GTB Standard Time": "Europe/Bucharest",
  "FLE Standard Time": "Europe/Kiev",
  "Turkey Standard Time": "Europe/Istanbul",
  "Russian Standard Time": "Europe/Moscow",
  "Israel Standard Time": "Asia/Jerusalem",
  "South Africa Standard Time": "Africa/Johannesburg",
  "Egypt Standard Time": "Africa/Cairo",
  "Arab Standard Time": "Asia/Riyadh",
  "Arabian Standard Time": "Asia/Dubai",
  "India Standard Time": "Asia/Kolkata",
  "SE Asia Standard Time": "Asia/Bangkok",
  "China Standard Time": "Asia/Shanghai",
  "Singapore Standard Time": "Asia/Singapore",
  "Tokyo Standard Time": "Asia/Tokyo",
  "Korea Standard Time": "Asia/Seoul",
  "AUS Eastern Standard Time": "Australia/Sydney",
  "New Zealand Standard Time": "Pacific/Auckland",
};

export function inviteWhen(inv: Pick<Invite, "start" | "end" | "all_day" | "tzid">, localZone?: string): InviteWhen | null {
  const startWall = wall(inv.start);
  if (startWall === null) return null;
  let start = startWall, end = wall(inv.end);
  // `shown` é o fuso em que se formata: "UTC" mostra a hora de parede como veio (dia inteiro, hora local ou fuso desconhecido).
  let shown: string | undefined = "UTC";
  let zoneName = "";
  let converted = false;
  if (!inv.all_day && inv.tzid) {
    const tzid = WINDOWS_ZONES[inv.tzid] ?? inv.tzid;
    try {
      const at = (t: number) => (tzid === "UTC" ? t : zoned(t, tzid));
      start = at(startWall);
      end = end === null ? null : at(end);
      shown = localZone;
      converted = true;
    } catch {
      zoneName = inv.tzid;
    }
  }
  const date = format(shown, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const time = format(shown, { hour: "2-digit", minute: "2-digit" });
  if (converted) {
    const name = format(shown, { timeZoneName: "longGeneric" }).formatToParts(start).find((p) => p.type === "timeZoneName")?.value ?? "";
    // O nome genérico de Brasília vem como "Horário Padrão de …": o "Padrão" só confunde.
    zoneName = name.replace(/^Horário(?: Padrão)?/, "horário");
  }
  const zone = zoneName ? `, ${zoneName}` : "";
  const startDay = date.format(start);
  let text: string;
  if (inv.all_day) {
    // `end` é o dia seguinte ao último (exclusivo).
    const last = end === null ? start : Math.max(start, end - 86_400_000);
    const lastDay = date.format(last);
    text = lastDay === startDay ? `${startDay} · dia inteiro` : `${startDay} até ${lastDay} · dia inteiro`;
  } else if (end === null || end <= start) {
    text = `${startDay} · ${time.format(start)}${zone}`;
  } else if (date.format(end) === startDay) {
    text = `${startDay} · ${time.format(start)} às ${time.format(end)}${zone}`;
  } else {
    text = `${startDay}, ${time.format(start)} até ${date.format(end)}, ${time.format(end)}${zone}`;
  }
  return {
    day: format(shown, { day: "numeric" }).format(start),
    month: format(shown, { month: "short" }).format(start).replace(".", ""),
    text,
  };
}
