// E-mail HTML no tema do app: o que não traz fundo próprio (resposta do Gmail/Outlook, texto com assinatura) vira texto
// sobre a superfície do leitor; newsletter com fundo colorido ou imagem de fundo fica como foi desenhada, num cartão claro.
// Sem imports: roda no `node --test` como está (o contraste repete a conta de themes.ts).

type RGB = [number, number, number];
const lum = (c: RGB) => {
  const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: RGB, b: RGB) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** `#rgb`, `#rrggbb`, `rgb()`/`rgba()`, `white`. Transparente vira `null` com `alpha` 0; cor desconhecida, `undefined`. */
function parse(value: string): { rgb: RGB; alpha: number } | null | undefined {
  const v = value.trim().toLowerCase().replace(/\s*!important$/, "");
  if (/^(transparent|none|inherit|initial|unset|currentcolor)$/.test(v)) return null;
  if (v === "white") return { rgb: [255, 255, 255], alpha: 1 };
  if (v === "black") return { rgb: [0, 0, 0], alpha: 1 };
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  if (m) {
    const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
    return { rgb: [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB, alpha: 1 };
  }
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v);
  if (!m) return undefined;
  const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return { rgb: [+m[1], +m[2], +m[3]], alpha: a };
}

const hex = (c: RGB) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
/** Quase branco (ou transparente): fundo que o tema pode trocar pela superfície sem perder nada do desenho. */
const plainBg = (value: string) => {
  const c = parse(value);
  return c === null || (c !== undefined && (c.alpha === 0 || c.rgb.every((x) => x >= 240)));
};

/**
 * O e-mail tem fundo próprio (cor que não é branca, imagem de fundo)? Então mantém as cores dele.
 * Na dúvida (cor que não sei ler), também mantém: errar para o cartão claro nunca deixa texto ilegível.
 */
export function keepsOwnColors(html: string): boolean {
  if (/\bbackground\s*=|url\s*\(/i.test(html)) return true;
  for (const m of html.matchAll(/\bbgcolor\s*=\s*["']?\s*([^"'\s>]+)/gi)) if (!plainBg(m[1])) return true;
  for (const m of html.matchAll(/\bbackground(?:-color)?\s*:\s*([^;"'}<]+)/gi)) if (!plainBg(m[1])) return true;
  return false;
}

/** Cor calculada quase branca: fundo que vira a superfície do tema (`min` 240) ou filete claro que vira a linha do tema (`min` 200). */
export const isNearWhite = (computed: string, min = 240) => {
  const c = parse(computed);
  return !!c && c.alpha > 0 && c.rgb.every((x) => x >= min);
};

/**
 * Cor de texto que some sobre a superfície do tema (preto do Outlook no escuro): devolve a mesma cor aproximada do texto
 * do tema até 4,5:1, mantendo um pouco do tom (vermelho continua avermelhado). Legível como está: `null`.
 */
export function readableColor(computed: string, surface: string, text: string, min = 4.5): string | null {
  const c = parse(computed);
  if (!c || c.alpha === 0) return null;
  const s = fromHex(surface), t = fromHex(text);
  if (contrast(c.rgb, s) >= min) return null;
  let out = c.rgb;
  for (let step = 1; step <= 20 && contrast(out, s) < min; step++) out = c.rgb.map((v, i) => v + (t[i] - v) * step / 20) as RGB;
  return hex(out);
}
