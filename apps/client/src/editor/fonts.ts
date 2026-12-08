// Fontes e tamanhos do editor. As famílias vão com alternativas porque quem recebe pode não ter a primeira instalada.
import type { OutFont } from "../richtext";

export const FONTS: { label: string; family: string }[] = [
  { label: "Aptos", family: "Aptos, Calibri, Arial, sans-serif" },
  { label: "Arial", family: "Arial, Helvetica, sans-serif" },
  { label: "Calibri", family: "Calibri, Arial, Helvetica, sans-serif" },
  { label: "Cambria", family: "Cambria, Georgia, serif" },
  { label: "Courier New", family: "'Courier New', Courier, monospace" },
  { label: "Garamond", family: "Garamond, Georgia, serif" },
  { label: "Georgia", family: "Georgia, 'Times New Roman', serif" },
  { label: "Segoe UI", family: "'Segoe UI', Tahoma, Arial, sans-serif" },
  { label: "Tahoma", family: "Tahoma, Verdana, sans-serif" },
  { label: "Times New Roman", family: "'Times New Roman', Times, serif" },
  { label: "Trebuchet MS", family: "'Trebuchet MS', Tahoma, sans-serif" },
  { label: "Verdana", family: "Verdana, Geneva, sans-serif" },
];

/** Tamanhos em pontos, como no Outlook. */
export const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];

/** Calibri 11: o padrão do Outlook, com Arial para quem não tem Calibri. */
export const DEFAULT_FONT: OutFont = { family: FONTS[2].family, size: 11 };

/** Primeiro nome de uma lista de famílias, sem aspas. */
export const firstFamily = (family: string) => family.split(",")[0].trim().replace(/^['"]|['"]$/g, "");

/** Nome para mostrar na barra: o da lista quando a família é conhecida, senão o primeiro nome dela. */
export function fontLabel(family: string): string {
  const first = firstFamily(family).toLowerCase();
  return FONTS.find((f) => f.label.toLowerCase() === first)?.label ?? firstFamily(family);
}

/** `composeFont` das configurações; valor ausente ou quebrado cai no padrão. */
export function parseComposeFont(raw: string | undefined): OutFont {
  try {
    const v = JSON.parse(raw ?? "") as Partial<OutFont>;
    const font = FONTS.find((f) => f.family === v.family);
    const size = SIZES.includes(Number(v.size)) ? Number(v.size) : DEFAULT_FONT.size;
    return { family: font?.family ?? DEFAULT_FONT.family, size };
  } catch {
    return DEFAULT_FONT;
  }
}
