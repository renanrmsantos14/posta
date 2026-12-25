// Desfazer e refazer do editor, por instantâneos do HTML com a seleção. O desfazer nativo do navegador se perde quando
// o DOM é alterado por código (tabela, imagem, tamanho de fonte), então o editor guarda o próprio histórico.

type Path = number[];
interface Sel { anchor: Path; anchorOffset: number; focus: Path; focusOffset: number }
interface Entry { html: string; sel: Sel | null; typing: boolean; at: number }

const MAX_ENTRIES = 200;
/** Digitação seguida, com pausa menor que esta, conta como um passo só. */
const TYPING_GAP_MS = 1000;

function pathOf(root: Node, node: Node): Path | null {
  const path: Path = [];
  for (let n: Node | null = node; n && n !== root; n = n.parentNode) {
    if (!n.parentNode) return null;
    path.unshift(Array.prototype.indexOf.call(n.parentNode.childNodes, n));
  }
  return path;
}

function nodeAt(root: Node, path: Path): Node | null {
  let n: Node | null = root;
  for (const i of path) n = n?.childNodes[i] ?? null;
  return n;
}

function saveSel(root: HTMLElement): Sel | null {
  const s = window.getSelection();
  if (!s?.anchorNode || !s.focusNode || !root.contains(s.anchorNode) || !root.contains(s.focusNode)) return null;
  const anchor = pathOf(root, s.anchorNode);
  const focus = pathOf(root, s.focusNode);
  return anchor && focus ? { anchor, anchorOffset: s.anchorOffset, focus, focusOffset: s.focusOffset } : null;
}

function restoreSel(root: HTMLElement, sel: Sel | null) {
  const s = window.getSelection();
  if (!s) return;
  const a = sel && nodeAt(root, sel.anchor);
  const f = sel && nodeAt(root, sel.focus);
  const len = (n: Node) => (n.nodeType === Node.TEXT_NODE ? (n.textContent ?? "").length : n.childNodes.length);
  try {
    if (a && f && sel) s.setBaseAndExtent(a, Math.min(sel.anchorOffset, len(a)), f, Math.min(sel.focusOffset, len(f)));
    else { s.selectAllChildren(root); s.collapseToEnd(); }
  } catch { /* nó sumiu entre o instantâneo e agora: fica sem seleção */ }
}

export class History {
  private entries: Entry[] = [];
  private index = -1;
  /** Imagens embutidas saem dos instantâneos (viram um marcador curto): 200 cópias de uma foto não cabem na memória. */
  private images = new Map<string, string>();
  private tokens = new Map<string, string>();

  private pack(html: string): string {
    return html.replace(/src="(data:[^"]{200,})"/g, (_, data: string) => {
      let token = this.images.get(data);
      if (!token) {
        token = `posta-img:${this.images.size}`;
        this.images.set(data, token);
        this.tokens.set(token, data);
      }
      return `src="${token}"`;
    });
  }

  private unpack(html: string): string {
    return html.replace(/src="(posta-img:\d+)"/g, (m, token: string) => (this.tokens.has(token) ? `src="${this.tokens.get(token)}"` : m));
  }

  /** Começa do zero com o conteúdo atual (conteúdo novo carregado no editor). */
  reset(root: HTMLElement) {
    this.entries = [{ html: this.pack(root.innerHTML), sel: null, typing: false, at: 0 }];
    this.index = 0;
  }

  /** Guarda o estado atual. `typing` junta a digitação seguida num passo; `breakBefore` força um passo novo (espaço, Enter). */
  record(root: HTMLElement, typing = false, breakBefore = false) {
    const html = this.pack(root.innerHTML);
    const cur = this.entries[this.index];
    const now = Date.now();
    if (cur && cur.html === html) { cur.sel = saveSel(root); return; }
    const entry: Entry = { html, sel: saveSel(root), typing, at: now };
    if (typing && !breakBefore && cur?.typing && now - cur.at < TYPING_GAP_MS && this.index === this.entries.length - 1) {
      this.entries[this.index] = entry;
      return;
    }
    this.entries.length = this.index + 1;
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) this.entries.shift();
    this.index = this.entries.length - 1;
  }

  /** Fecha o passo de digitação em curso: o próximo caractere abre outro. */
  seal() {
    const cur = this.entries[this.index];
    if (cur) cur.typing = false;
  }

  canUndo = () => this.index > 0;
  canRedo = () => this.index < this.entries.length - 1;

  private apply(root: HTMLElement, i: number): boolean {
    const e = this.entries[i];
    if (!e) return false;
    this.index = i;
    e.typing = false;
    root.innerHTML = this.unpack(e.html);
    restoreSel(root, e.sel);
    return true;
  }

  undo = (root: HTMLElement) => this.canUndo() && this.apply(root, this.index - 1);
  redo = (root: HTMLElement) => this.canRedo() && this.apply(root, this.index + 1);
}
