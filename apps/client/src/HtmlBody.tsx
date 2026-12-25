import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { MagnifyingGlassMinus, MagnifyingGlassPlus } from "@phosphor-icons/react";
import { isTauri } from "./api";
import { fixViewportUnits, isNearWhite, keepsOwnColors, readableColor, usesViewportHeight } from "./emailTheme";
import { bodyImage, ImageViewer, type BodyImage } from "./ImageViewer";
import { contrastRatio, HEX, minContrast } from "./themes";
import { toast } from "./toast";

// Sem scripts, sem formulários, sem fontes externas; imagens só data:/cid: até o usuário liberar a rede.
// O srcdoc herda a CSP do app (tauri.conf.json), que por isso também precisa permitir https:/http: em img-src.
const csp = (remote: boolean) =>
  `default-src 'none'; img-src data: cid:${remote ? " https: http:" : ""}; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'`;

const REMOTE = /\b(?:src|srcset|background|poster)\s*=\s*["']?\s*https?:|url\(\s*["']?https?:|@import/i;
const STRIP = "script, meta, base, link, iframe, frame, object, embed, form, noscript";
/** Só um cinto de segurança: o e-mail abre inteiro e quem rola é o leitor. */
const MAX_HEIGHT = 500_000;
/** Abaixo disso o texto fica ilegível: o que ainda não couber (tabela muito larga) rola na lateral. */
const MIN_FIT = 0.5;

// A altura do iframe segue a do conteúdo, então o conteúdo não pode depender da altura do iframe: `100vh` cresce sem
// parar, e `height:100%` congela no que o iframe tinha antes de o e-mail carregar (a tela em branco).
// Em `@layer`: `!important` em camada vence o `height:100%!important` do `<style>` do e-mail, em qualquer posição.
const AUTO_HEIGHT_CSS = "@layer altura{html,body{height:auto!important;min-height:0!important;max-height:none!important}}";

/** Abaixo disso é ícone ou logo de assinatura: não vira botão de ampliar. */
const ZOOM_MIN = 96;
const ZOOM_CSS = "img[data-zoom]{cursor:zoom-in}img[data-zoom]:focus-visible{outline:2px solid #2383e2;outline-offset:-2px}";

const FONT_CSS = `font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-wrap:anywhere;word-break:break-word}
img{max-width:100%;height:auto}pre{white-space:pre-wrap}`;
/** E-mail com fundo próprio (newsletter): cartão claro, como foi desenhado, com respiro até a borda. */
const CARD_CSS = `html{color-scheme:light}body{margin:0;padding:12px 16px;background:#fff;color:#1b1b1b;${FONT_CSS}a{color:#1f6c9f}`;
/**
 * E-mail sem fundo próprio: texto direto na superfície do leitor, nas cores do tema; impresso volta a preto no branco.
 * A cor corrigida vai numa `@layer`: `!important` em camada vence o `!important` solto do `<style>` do e-mail.
 */
const themedCss = (p: Palette) => `html{color-scheme:${p.dark ? "dark" : "light"}}body{margin:0;padding:0;background:transparent;color:${p.text};${FONT_CSS}
a{color:${p.blue}}@layer tema{@media screen{[data-themed]{color:var(--themed)!important}}}@media print{body,[data-themed]{color:#000!important}}`;

/** Cores do tema aplicado no <html> (themes.ts). Muda junto com `data-theme` e as variáveis do tema personalizado. */
interface Palette { key: string; surface: string; text: string; blue: string; line: string; dark: boolean; min: number }
/** `#rrggbb` de uma cor do tema. O build minifica `#ffffff` para `#fff`, e o cálculo de contraste quer os 6 dígitos. */
const hex = (v: string) => {
  const c = v.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(c)) return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  return HEX.test(c) ? c : "";
};
function readPalette(): Palette | null {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const [surface, text, blue] = ["--surface", "--text", "--blue"].map((v) => hex(cs.getPropertyValue(v)));
  // O filete só pinta borda: aceita qualquer cor do tema (inclusive `rgba`).
  const line = cs.getPropertyValue("--line").trim().toLowerCase();
  if (!surface || !text || !blue) return null;
  return { key: `${surface}${text}${blue}${line}`, surface, text, blue, line: line || text, dark: contrastRatio(surface, "#000000") < contrastRatio(surface, "#ffffff"),
    min: minContrast(root.dataset.theme ?? "") };
}
let palette: Palette | null | undefined;
const paletteSubs = new Set<() => void>();
let paletteObserver: MutationObserver | undefined;
function subscribePalette(f: () => void) {
  paletteSubs.add(f);
  paletteObserver ??= new MutationObserver(() => {
    const next = readPalette();
    if (next?.key === palette?.key) return;
    palette = next;
    paletteSubs.forEach((g) => g());
  });
  paletteObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style"] });
  return () => {
    paletteSubs.delete(f);
    if (!paletteSubs.size) { paletteObserver?.disconnect(); paletteObserver = undefined; palette = undefined; }
  };
}
const usePalette = () => useSyncExternalStore(subscribePalette, () => (palette === undefined ? (palette = readPalette()) : palette));

const SIDES = ["Top", "Right", "Bottom", "Left"] as const;
/** Depois de renderizar: fundo branco vira a superfície, filete claro vira a linha do tema, texto escuro demais (preto do Outlook) clareia até ler bem. */
function themeColors(doc: Document, p: Palette) {
  const view = doc.defaultView;
  if (!view) return;
  for (const el of [doc.body, ...doc.body.querySelectorAll<HTMLElement>("*")]) {
    const cs = view.getComputedStyle(el);
    if (isNearWhite(cs.backgroundColor)) el.style.setProperty("background-color", "transparent", "important");
    if (p.dark) for (const side of SIDES) {
      if (cs[`border${side}Width`] !== "0px" && isNearWhite(cs[`border${side}Color`], 200)) el.style.setProperty(`border-${side.toLowerCase()}-color`, p.line, "important");
    }
    const fixed = readableColor(cs.color, p.surface, p.text, p.min);
    // Pela folha de estilo, e não inline: inline com !important venceria o preto da impressão.
    if (fixed) { el.style.removeProperty("color"); el.style.setProperty("--themed", fixed); el.dataset.themed = ""; }
  }
}

/** Zoom do leitor (como no Outlook): multiplica o "ajustar à largura"; fica salvo e vale para todas as mensagens. */
const ZOOM_KEY = "posta.readerZoom";
const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const zoomSubs = new Set<() => void>();
let zoom = (() => {
  try { const v = Number(localStorage.getItem(ZOOM_KEY)); return ZOOM_STEPS.includes(v) ? v : 1; } catch { return 1; }
})();
function setReaderZoom(next: number) {
  zoom = next;
  try { localStorage.setItem(ZOOM_KEY, String(next)); } catch { /* sem armazenamento: vale só nesta sessão */ }
  zoomSubs.forEach((f) => f());
}
/** dir 0 volta a 100%; 1/-1 anda um degrau. */
function stepReaderZoom(dir: 1 | -1 | 0) {
  if (dir === 0) return setReaderZoom(1);
  const i = ZOOM_STEPS.indexOf(zoom);
  setReaderZoom(ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, i + dir))]);
}
const useReaderZoom = () => useSyncExternalStore((f) => (zoomSubs.add(f), () => zoomSubs.delete(f)), () => zoom);

/** Ctrl+roda, Ctrl+= / Ctrl+- / Ctrl+0: zoom do email em vez da janela. Touchpad manda dezenas de eventos por gesto: um degrau a cada 150 ms. */
let lastWheel = 0;
function zoomKeys(e: KeyboardEvent | WheelEvent) {
  if (!e.ctrlKey && !e.metaKey) return false;
  // `instanceof WheelEvent` falha aqui: o evento nasce no realm do iframe, não no da janela principal.
  if ("deltaY" in e) {
    const now = performance.now();
    if (e.deltaY && now - lastWheel > 150) { lastWheel = now; stepReaderZoom(e.deltaY < 0 ? 1 : -1); }
    return true;
  }
  const dir = e.key === "=" || e.key === "+" ? 1 : e.key === "-" ? -1 : e.key === "0" ? 0 : null;
  if (dir === null) return false;
  stepReaderZoom(dir);
  return true;
}

export function ZoomControls() {
  const z = useReaderZoom();
  return (
    <div className="zoom" role="group" aria-label="Zoom da mensagem">
      <button type="button" className="icon-btn" onClick={() => stepReaderZoom(-1)} disabled={z === ZOOM_STEPS[0]}
        aria-label="Diminuir zoom" title="Diminuir zoom (Ctrl+-)"><MagnifyingGlassMinus size={15} weight="bold" /></button>
      <button type="button" className="zoom-pct" onClick={() => stepReaderZoom(0)} title="Voltar a 100% (Ctrl+0)">{Math.round(z * 100)}%</button>
      <button type="button" className="icon-btn" onClick={() => stepReaderZoom(1)} disabled={z === ZOOM_STEPS[ZOOM_STEPS.length - 1]}
        aria-label="Aumentar zoom" title="Aumentar zoom (Ctrl+=)"><MagnifyingGlassPlus size={15} weight="bold" /></button>
    </div>
  );
}

export function hasRemoteImages(html: string) {
  return REMOTE.test(html);
}

function buildDoc(html: string, remote: boolean, p: Palette | null) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll(STRIP).forEach((n) => n.remove());
  doc.querySelectorAll("a[target]").forEach((a) => a.removeAttribute("target"));
  if (usesViewportHeight(html)) {
    doc.querySelectorAll("style").forEach((n) => { n.textContent = fixViewportUnits(n.textContent ?? ""); });
    doc.querySelectorAll("[style]").forEach((n) => n.setAttribute("style", fixViewportUnits(n.getAttribute("style") ?? "")));
  }
  // O `style` do próprio `<body>` vence qualquer folha: a altura sai dele.
  for (const prop of ["height", "min-height", "max-height"]) doc.body.style.removeProperty(prop);
  const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp(remote)}"><style>${AUTO_HEIGHT_CSS}${p ? themedCss(p) : CARD_CSS}</style>`;
  return `<!doctype html><html><head>${head}${doc.head.innerHTML}<style>${ZOOM_CSS}</style></head>${doc.body.outerHTML}</html>`;
}

/** Documentos já montados (sanitização + CSP): reabrir uma mensagem recente não refaz o parse. */
const DOC_CACHE_MAX = 40;
/**
 * HTML maior que isto (foto embutida em `data:`) não entra: a chave e o documento seriam duas cópias grandes retidas,
 * e o `useMemo` já segura a mensagem aberta. Com o teto por item, o cache tem teto de tamanho.
 */
const DOC_CACHE_ITEM = 250_000;
const docCache = new Map<string, string>();
function cachedDoc(html: string, remote: boolean, p: Palette | null) {
  if (html.length > DOC_CACHE_ITEM) return buildDoc(html, remote, p);
  const key = (remote ? "1" : "0") + (p?.key ?? "") + html;
  const hit = docCache.get(key);
  if (hit !== undefined) {
    docCache.delete(key);
    docCache.set(key, hit);
    return hit;
  }
  const doc = buildDoc(html, remote, p);
  docCache.set(key, doc);
  if (docCache.size > DOC_CACHE_MAX) docCache.delete(docCache.keys().next().value!);
  return doc;
}

export async function openExternal(url: string) {
  if (isTauri) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

let writeMailto: ((url: string) => void) | null = null;
/** O app registra aqui quem abre `mailto:` no próprio painel de escrita (fora dele, o sistema abriria outro cliente). */
export const handleMailto = (fn: (url: string) => void) => {
  writeMailto = fn;
};

/** Abre o link fora do app (`mailto:` fica no app); falha vira aviso. */
export const openLink = (url: string) => {
  if (writeMailto && /^mailto:/i.test(url)) return writeMailto(url);
  openExternal(url).catch((err) => toast(`Não foi possível abrir o link: ${String(err)}`, "error"));
};

/** Foto do corpo ganha cursor de lupa e entra no Tab. Link em volta da imagem continua sendo link. */
function markZoomable(el: EventTarget | null) {
  const img = el as HTMLImageElement;
  if (!bodyImage(img) || img.closest("a[href]") || img.naturalWidth < ZOOM_MIN || img.naturalHeight < ZOOM_MIN) return;
  img.dataset.zoom = "";
  img.tabIndex = 0;
  img.setAttribute("role", "button");
  img.setAttribute("aria-label", img.alt ? `Ampliar imagem ${img.alt}` : "Ampliar imagem");
}
export type BodyContext = (x: number, y: number, selection: string, image?: BodyImage) => void;

/**
 * Email HTML num iframe isolado. `sandbox="allow-same-origin"` (sem allow-scripts) mantém scripts
 * desligados e deixa só o app ler o documento para medir a altura e capturar cliques nos links.
 */
export function HtmlBody({ html, remote, onContext }: { html: string; remote: boolean; onContext?: BodyContext }) {
  const [viewing, setViewing] = useState<BodyImage | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  // O leitor reaproveita este componente entre mensagens: a foto ampliada é da anterior.
  useEffect(() => setViewing(null), [html]);
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(120);
  const userZoom = useReaderZoom();
  const zoomRef = useRef(userZoom);
  zoomRef.current = userZoom;
  const refit = useRef<() => void>(() => {});
  const theme = usePalette();
  const own = useMemo(() => keepsOwnColors(html), [html]);
  const themed = own ? null : theme;
  const themedRef = useRef(themed);
  themedRef.current = themed;
  const srcDoc = useMemo(() => cachedDoc(html, remote, themed), [html, remote, themed]);
  const ctx = useRef(onContext);
  ctx.current = onContext;

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let observer: ResizeObserver | undefined;
    const wired = new WeakSet<Document>();
    const attach = () => {
      const doc = frame.contentDocument;
      // O documento vazio de antes do srcdoc mediria altura zero.
      if (!doc?.documentElement || !doc.body || doc.URL === "about:blank") return;
      observer?.disconnect();
      if (themedRef.current && !wired.has(doc)) themeColors(doc, themedRef.current);
      // Ajusta à largura: emails de largura fixa (600–700 px) encolhem até caber, sem barra lateral (até MIN_FIT); o zoom do usuário multiplica.
      const fit = () => {
        const root = doc.documentElement;
        root.style.zoom = "1";
        const natural = Math.max(root.scrollWidth, doc.body.scrollWidth);
        const avail = frame.clientWidth;
        const z = (natural > avail + 1 ? Math.max(MIN_FIT, avail / natural) : 1) * zoomRef.current;
        root.style.zoom = String(z);
        // Mede depois do zoom: conteúdo fluido refaz a quebra de linha e não transborda mesmo com zoom acima de 100%.
        const scrolls = root.scrollWidth > root.clientWidth + 1;
        root.style.overflowX = scrolls ? "auto" : "hidden";
        // Quando rola na lateral, a barra ocupa espaço embaixo: soma a altura dela.
        setHeight(Math.min(MAX_HEIGHT, Math.ceil(root.getBoundingClientRect().height) + (scrolls ? 20 : 2)));
      };
      refit.current = fit;
      observer = new ResizeObserver(fit);
      observer.observe(frame);
      observer.observe(doc.body);
      fit();
      doc.querySelectorAll("img").forEach(markZoomable);
      if (wired.has(doc)) return;
      wired.add(doc);
      // `load` de imagem não sobe: só na captura.
      doc.addEventListener("load", (e) => markZoomable(e.target), true);
      const open = (el: EventTarget | null) => {
        const image = (el as Element | null)?.matches?.("img[data-zoom]") ? bodyImage(el) : null;
        if (image) { opener.current = el as HTMLElement; setViewing(image); }
        return !!image;
      };
      doc.addEventListener("wheel", (e) => { if (zoomKeys(e)) e.preventDefault(); }, { passive: false });
      doc.addEventListener("keydown", (e) => {
        if (zoomKeys(e) || ((e.key === "Enter" || e.key === " ") && open(e.target))) e.preventDefault();
      });
      doc.addEventListener("contextmenu", (e) => {
        if (!ctx.current) return;
        e.preventDefault();
        const r = frame.getBoundingClientRect();
        ctx.current(r.left + e.clientX, r.top + e.clientY, doc.getSelection()?.toString() ?? "", bodyImage(e.target) ?? undefined);
      });
      doc.addEventListener("click", (e) => {
        const a = (e.target as Element | null)?.closest?.("a[href], area[href]") as HTMLAnchorElement | null;
        if (!a) return void open(e.target);
        e.preventDefault();
        // `.href` já vem sem espaços/quebras de linha que newsletters deixam no atributo.
        const href = a.href.trim();
        if (!/^(https?:|mailto:|tel:)/i.test(href)) return;
        openLink(href);
      });
    };
    frame.addEventListener("load", attach);
    attach();
    return () => {
      frame.removeEventListener("load", attach);
      observer?.disconnect();
    };
  }, [srcDoc]);
  useEffect(() => refit.current(), [userZoom]);

  return (
    <>
      <iframe ref={ref} className={themed ? "html-body is-themed" : "html-body"} title="Conteúdo da mensagem" sandbox="allow-same-origin"
        srcDoc={srcDoc} style={{ height, colorScheme: themed?.dark ? "dark" : "light" }} />
      {viewing && <ImageViewer image={viewing} onClose={() => {
        setViewing(null);
        // O foco volta à foto: é o iframe e, dentro dele, a imagem.
        requestAnimationFrame(() => { ref.current?.focus({ preventScroll: true }); opener.current?.focus({ preventScroll: true }); });
      }} />}
    </>
  );
}
