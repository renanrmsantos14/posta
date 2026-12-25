// Movimento que mostra de onde a coisa veio: o assunto voa da linha até o título, a marcação do item ativo desliza, a janela de
// escrever nasce do toque e o tema novo abre em círculo. Só roda em resposta a um toque do ponteiro: ação de teclado se repete
// centenas de vezes por dia e entra seca, e "reduzir movimento" no sistema tira o deslocamento (a janela de escrever fica só com
// a opacidade; sem toque recente, ela sobe um pouco em vez de nascer do botão). Só `transform`, `opacity` e `clip-path` animam.
// As trocas que são só CSS (cascata da lista, entrada do conteúdo do leitor, pressão dos botões) ficam no styles.css.
import { flushSync } from "react-dom";
import { isNarrow } from "./layout/narrow";

const root = document.documentElement;
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
/** O `--ease-out` do styles.css, para as animações criadas aqui. */
const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
/** O `--ease-drawer` do styles.css: a curva da folha do leitor no celular. */
const EASE_DRAWER = "cubic-bezier(0.32, 0.72, 0, 1)";
/** Mola amortecida, sem quique, para a marcação que desliza. Motor sem `linear()` fica com o ease-out. */
const GLIDE = CSS.supports("transition-timing-function", "linear(0, 1)")
  ? "linear(0, 0.041, 0.136, 0.254, 0.377, 0.493, 0.597, 0.687, 0.761, 0.821, 0.868, 0.905, 0.933, 0.954, 0.969, 0.98, 0.988, 0.993, 0.997, 0.999, 1, 1.001, 1)"
  : EASE_OUT;
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta"]);

/** A última entrada foi o teclado? */
let viaKey = false;
/** Último toque do ponteiro: de onde o movimento nasce. */
let press = { x: 0, y: 0, at: -Infinity };

export const motionOn = () => !reduce.matches;
/** A ação em curso veio de um toque de agora há pouco, e não do teclado. */
const pressed = () => !viaKey && performance.now() - press.at < 1000;
/** A ação em curso pode animar: veio do ponteiro e o sistema não pede menos movimento. */
export const animates = () => pressed() && motionOn();

/** Liga os dois ouvintes de que tudo aqui depende: quem deu a última entrada e onde foi o toque. */
export function startMotion() {
  // Modificador não conta: segurar Ctrl repete `keydown` e desligaria o movimento de um Ctrl+clique.
  addEventListener("keydown", (e) => { if (!MODIFIERS.has(e.key)) viaKey = true; }, { capture: true, passive: true });
  addEventListener("pointerdown", (e) => {
    viaKey = false;
    press = { x: e.clientX, y: e.clientY, at: performance.now() };
    if (e.target instanceof Element) armGlide(e.target);
  }, { capture: true, passive: true });
}

// ---------- Abrir e-mail: o assunto sai da linha e vira o título ----------
/** Onde começa o texto de um elemento: é o último nó (antes dele podem vir etiquetas e ícones). */
function textRect(el: Element) {
  const range = document.createRange();
  range.selectNodeContents(el.lastChild ?? el);
  return range.getBoundingClientRect();
}

let lifted: { rect: DOMRect; size: number } | null = null;
let flight: Animation | null = null;

/** Antes de a seleção mudar: guarda de onde o assunto sai. `null` (abertura seca, ou sem a linha na tela) fica sem voo. */
export function liftTitle(subject: Element | null) {
  lifted = subject && { rect: textRect(subject), size: parseFloat(getComputedStyle(subject).fontSize) };
}

/**
 * Com o título novo já desenhado: uma cópia dele voa da linha até o lugar (FLIP) e o título de verdade aparece no pouso.
 * A cópia é fixa na janela porque o leitor corta o que sai dele. Quem esconde o título é o painel (`data-flying`), não o nó:
 * o corpo pode chegar no meio do voo sem nada pular.
 */
export function landTitle(h1: HTMLElement | null) {
  const from = lifted;
  lifted = null;
  flight?.cancel();
  const pane = h1?.closest<HTMLElement>(".reader");
  if (!from || !h1 || !pane) return;
  const box = pane.getBoundingClientRect(), to = h1.getBoundingClientRect(), text = textRect(h1);
  // Leitor fora da tela (painel de leitura desligado, sem a mensagem em tela cheia): o título não tem caixa e a cópia voaria
  // até o canto da janela. Leitor rolado, com o título fora da vista: a cópia pousaria por cima das barras.
  if (!to.width || to.top < box.top || to.top > box.bottom) return;
  // No celular o leitor é uma folha que ainda está entrando: o destino desconta o deslocamento dela, e o voo acompanha a
  // duração e a curva dela para os dois chegarem juntos.
  const css = getComputedStyle(pane);
  const sheet = new DOMMatrixReadOnly(css.transform);
  const sliding = sheet.m41 !== 0 || sheet.m42 !== 0;
  const duration = sliding ? parseFloat(css.transitionDuration) * 1000 : 220;
  const x = to.left - sheet.m41, y = to.top - sheet.m42;
  const scale = from.size / parseFloat(getComputedStyle(h1).fontSize);
  const dx = from.rect.left - x - (text.left - to.left) * scale, dy = from.rect.top - y - (text.top - to.top) * scale;

  const copy = document.createElement("div");
  copy.className = "title-fly";
  copy.setAttribute("aria-hidden", "true");
  copy.append(...h1.cloneNode(true).childNodes);
  copy.style.cssText = `left:${x}px;top:${y}px;width:${to.width}px`;
  document.body.append(copy);
  pane.dataset.flying = "";
  const fly = copy.animate({ transform: [`translate(${dx}px, ${dy}px) scale(${scale})`, "none"] }, {
    duration,
    easing: sliding ? EASE_DRAWER : EASE_OUT,
  });
  flight = fly;
  // Vale para o pouso e para o voo cancelado por outro: só o voo em curso devolve o título.
  const end = () => {
    copy.remove();
    if (flight !== fly) return;
    flight = null;
    delete pane.dataset.flying;
  };
  fly.finished.then(end, end);
}

// ---------- Marcação do item ativo que desliza (lateral, seções das Configurações, Foco/Outros) ----------
/** Caixas com marcação de item ativo (o `::before` do item, no styles.css) e o seletor do item marcado. */
const GLIDES = [
  { box: ".rail, .rail-panel, .settings-nav", on: '.nav-item[aria-current="page"]' },
  { box: ".focus-tabs", on: '[role="tab"][aria-selected="true"]' },
];
let watch: MutationObserver | null = null;

/**
 * Toque dentro de uma dessas caixas: mede a marcação de agora e observa só essa caixa. Se o item ativo mudar, a marcação do
 * novo parte do lugar da antiga e desliza até ele (FLIP no `::before`). Fora do toque não há observador nenhum: a abertura
 * e a rolagem da lista não pagam nada.
 */
function armGlide(target: Element) {
  watch?.disconnect();
  watch = null;
  const spec = motionOn() ? GLIDES.find((g) => target.closest(g.box)) : undefined;
  const box = spec && target.closest(spec.box);
  if (!spec || !box) return;
  // Com dois itens marcados (a mesma pasta em Favoritos e na lista), a marcação parte do mais próximo do toque.
  const far = (r: DOMRect) => Math.abs(r.top + r.height / 2 - press.y);
  const from = [...box.querySelectorAll(spec.on)].map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0).sort((a, b) => far(a) - far(b))[0];
  if (!from) return;
  const seen = new MutationObserver((list) => {
    const lit = list.map((m) => m.target).filter((el): el is HTMLElement => el instanceof HTMLElement && el.matches(spec.on));
    const to = lit.find((el) => el.contains(target)) ?? lit[0];
    if (!to) return;
    seen.disconnect();
    if (!animates()) return;
    const now = to.getBoundingClientRect();
    to.animate({ transform: [`translate(${from.left - now.left}px, ${from.top - now.top}px) scale(${from.width / now.width}, ${from.height / now.height})`, "none"] },
      { duration: 360, easing: GLIDE, pseudoElement: "::before" });
  });
  seen.observe(box, { subtree: true, attributes: true, attributeFilter: ["aria-current", "aria-selected"] });
  watch = seen;
}

// ---------- Escrever: a janela nasce do ponto tocado ----------
/**
 * `ref` da janela de escrever: ao montar, ela cresce a partir do toque que a abriu (escala em torno do ponto tocado, escrita
 * como translação para não mexer no `transform-origin` da janela). Depois de uma tecla, entra seca. A saída é do styles.css.
 */
export function composerIn(el: HTMLElement | null) {
  // Janela separada de escrita (`data-janela`, popout.ts): o Escrever é a janela inteira, não nasce de lugar nenhum.
  if (!el || viaKey || root.dataset.janela === "escrita") return;
  // "Reduzir movimento": fica só a opacidade.
  if (!motionOn()) return void el.animate({ opacity: [0, 1] }, { duration: 240, easing: EASE_OUT });
  // No celular escrever é uma folha de tela cheia: sobe de baixo, por onde desce ao fechar.
  if (isNarrow()) return void el.animate({ transform: ["translateY(100%)", "none"] }, { duration: 320, easing: EASE_DRAWER });
  // Sem toque recente não há de onde nascer (a janela abriu depois de buscar o e-mail a responder, ou reabriu sozinha após uma
  // falha de envio): sobe um pouco, como qualquer janela.
  const r = el.getBoundingClientRect(), scale = 0.9, k = 1 - scale;
  const from = pressed() ? `translate(${k * (press.x - r.left - r.width / 2)}px, ${k * (press.y - r.top - r.height / 2)}px) scale(${scale})` : "translateY(24px)";
  el.animate({ transform: [from, "none"], opacity: [0, 1] }, { duration: 240, easing: EASE_OUT });
}

// ---------- Tema: o novo abre em círculo a partir do clique ----------
let reveal: ViewTransition | undefined;
/**
 * Troca de tema (ação rara: a única View Transition do app; em abrir e-mail e trocar de pasta ela segura o conteúdo novo até
 * fotografar a tela antiga). Sem a API, pelo teclado ou com "reduzir movimento", `apply` roda direto e vale o esmaecer de
 * cores do themes.ts.
 */
export function revealTheme(apply: () => void) {
  if (!animates() || !("startViewTransition" in document)) return apply();
  const { x, y } = press;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.dataset.reveal = "";
  const swap = (reveal = document.startViewTransition(() => flushSync(apply)));
  swap.ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
    { duration: 520, easing: EASE_OUT, pseudoElement: "::view-transition-new(root)" })).catch(() => {});
  // Enquanto a transição dura, a página capturada não recebe clique (ele cai na raiz, nem `pointer-events` resolve): escolher
  // outro tema com o círculo aberto não fazia nada. Esse clique encerra o círculo e segue para o que está embaixo.
  const through = (e: MouseEvent) => {
    if (e.target !== root) return;
    swap.skipTransition();
    const init = { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY };
    document.elementFromPoint(e.clientX, e.clientY)?.dispatchEvent(new MouseEvent("click", init));
  };
  document.addEventListener("click", through, { capture: true, once: true });
  // Só a última transição tira o `data-reveal`: a anterior termina quando a nova começa.
  const end = () => {
    document.removeEventListener("click", through, true);
    if (reveal === swap) delete root.dataset.reveal;
  };
  swap.finished.then(end, end);
}
