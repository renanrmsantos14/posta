// Assinaturas: várias por conta, com uma padrão para mensagens novas e outra para respostas e encaminhamentos.
// Ficam nas configurações: `signatures` (a lista, em JSON) e `sigdef:<conta>` (os padrões da conta, em JSON).
// A assinatura antiga, de texto simples (`signature:<conta>`), continua valendo como a assinatura `legacy-<conta>`
// até ser editada (aí passa a morar na lista) ou excluída (aí a chave antiga é esvaziada).
// Sem nada do navegador aqui: testado em signatures.test.mjs.
import type { Settings } from "./api";

export interface Signature {
  id: string;
  name: string;
  /** HTML já limpo (sanitizeHtml). */
  html: string;
  /** Conta dona; vazio = serve a todas as contas. */
  account: string;
}

/** Id da assinatura usada em cada caso; vazio = nenhuma. */
export interface SigDefaults { fresh: string; reply: string }
export type SigKind = keyof SigDefaults;

export const SIGNATURES_KEY = "signatures";
export const sigDefaultsKey = (account: string) => `sigdef:${account}`;
const LEGACY_KEY = "signature:";
const LEGACY_ID = "legacy-";

/** Conta da assinatura antiga, ou null se a assinatura nasceu na lista nova. */
export const legacyAccount = (id: string) => (id.startsWith(LEGACY_ID) ? id.slice(LEGACY_ID.length) : null);
export const legacyKey = (account: string) => `${LEGACY_KEY}${account}`;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const textToHtml = (text: string) => text.split("\n").map((l) => `<div>${l === "" ? "<br>" : esc(l)}</div>`).join("");

function stored(raw: string | undefined): Signature[] {
  try {
    const list: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    return list.flatMap((s): Signature[] => {
      if (!s || typeof s.id !== "string" || !s.id || seen.has(s.id)) return [];
      seen.add(s.id);
      return [{ id: s.id, name: typeof s.name === "string" ? s.name : "", html: typeof s.html === "string" ? s.html : "", account: typeof s.account === "string" ? s.account : "" }];
    });
  } catch {
    return [];
  }
}

/** Todas as assinaturas: a lista gravada e, depois, as antigas de texto simples que ainda não entraram nela. */
export function parseSignatures(settings: Settings): Signature[] {
  const list = stored(settings[SIGNATURES_KEY]);
  const ids = new Set(list.map((s) => s.id));
  for (const [key, value] of Object.entries(settings)) {
    if (!key.startsWith(LEGACY_KEY) || !value?.trim()) continue;
    const account = key.slice(LEGACY_KEY.length);
    if (!ids.has(LEGACY_ID + account)) list.push({ id: LEGACY_ID + account, name: "Assinatura", html: textToHtml(value.trim()), account });
  }
  return list;
}

export const serializeSignatures = (list: Signature[]) => JSON.stringify(list);

/** As que a conta pode usar: primeiro as dela, depois as de todas as contas. */
export function signaturesFor(list: Signature[], account: string): Signature[] {
  return [...list.filter((s) => s.account === account), ...list.filter((s) => s.account === "")];
}

/** Padrões da conta. Sem escolha gravada, vale a primeira assinatura da conta; a que foi excluída vira "nenhuma". */
export function sigDefaults(settings: Settings, account: string, list: Signature[]): SigDefaults {
  const mine = signaturesFor(list, account);
  const ok = (id: unknown) => (typeof id === "string" && mine.some((s) => s.id === id) ? id : "");
  const raw = settings[sigDefaultsKey(account)];
  if (raw) {
    try {
      const v = JSON.parse(raw) as Partial<SigDefaults> | null;
      if (v && typeof v === "object") return { fresh: ok(v.fresh), reply: ok(v.reply) };
    } catch { /* valor quebrado: cai no padrão */ }
  }
  const first = mine[0]?.id ?? "";
  return { fresh: first, reply: first };
}

const BLOCK_START = /^\s*<(div|p|table|ul|ol|h[1-6]|blockquote|pre|hr)[\s>/]/i;

/** O bloco que entra na mensagem; assinatura vazia não gera bloco. */
export function signatureBlock(html: string): string {
  const inner = html.trim();
  if (!inner) return "";
  return `<div class="posta-signature">${BLOCK_START.test(inner) ? inner : `<div>${inner}</div>`}</div>`;
}

/** Assinatura padrão da conta para o caso (`fresh` = mensagem nova, `reply` = resposta ou encaminhamento). */
export function defaultSignature(settings: Settings, account: string, kind: SigKind): Signature | undefined {
  const list = parseSignatures(settings);
  const id = sigDefaults(settings, account, list)[kind];
  return id ? list.find((s) => s.id === id) : undefined;
}
