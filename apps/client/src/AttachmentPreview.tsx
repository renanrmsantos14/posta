// Pré-visualização de anexo dentro do app: sem gravar em disco nem abrir programa externo.
// Imagem, PDF (PDF.js sob demanda), texto, áudio e vídeo; o resto mostra "Sem visualização".
// Fecha por Esc, X ou clique fora; ← → trocam de anexo; o foco volta ao chip (quem abre cuida disso em onClose).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, DownloadSimple, FileDashed, FolderOpen, X } from "@phosphor-icons/react";
import { api, type Attachment } from "./api";
import { fmtSize } from "./format";
import { toast } from "./toast";
import { blobType, decodeText, position, previewKind, PREVIEW_MAX, type PreviewKind } from "./previewKind";
import "./preview.css";

const PdfPages = lazy(() => import("./PdfPages"));

interface Props {
  id: number;
  attachments: Attachment[];
  /** Posição (na lista) do anexo aberto primeiro. */
  start: number;
  /** Chamado ao fechar, com a posição do anexo que estava na tela (para devolver o foco ao chip dele). */
  onClose: (position: number) => void;
}

type State =
  | { s: "loading" }
  | { s: "error"; message: string; retry: boolean }
  | { s: "ready"; kind: PreviewKind; bytes: Uint8Array; url: string | null };

const EXIT_MS = 150;

export default function AttachmentPreview({ id, attachments, start, onClose }: Props) {
  const [pos, setPos] = useState(start);
  const [state, setState] = useState<State>({ s: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const att = attachments[pos];
  const kind = useMemo(() => previewKind(att.name, att.mime), [att]);
  const tooBig = att.size > PREVIEW_MAX;
  const noPreview = kind === "none" || tooBig;

  const close = useCallback(() => {
    setLeaving(true);
    setTimeout(() => onClose(pos), EXIT_MS);
  }, [onClose, pos]);

  const go = useCallback((d: number) => setPos((p) => Math.min(attachments.length - 1, Math.max(0, p + d))), [attachments.length]);

  // Carrega o conteúdo do anexo atual; trocar de anexo cancela o anterior e libera a URL.
  useEffect(() => {
    if (noPreview) return setState({ s: "ready", kind: "none", bytes: new Uint8Array(), url: null });
    let gone = false;
    let url: string | null = null;
    setState({ s: "loading" });
    api.readAttachment(id, att.index).then(
      (buf) => {
        if (gone) return;
        const bytes = new Uint8Array(buf);
        if (!bytes.length) return setState({ s: "error", message: "O anexo está vazio ou não foi baixado por inteiro.", retry: true });
        if (kind === "image" || kind === "audio" || kind === "video") {
          url = URL.createObjectURL(new Blob([bytes], { type: blobType(kind, att.name, att.mime) }));
        }
        setState({ s: "ready", kind, bytes, url });
      },
      (e) => !gone && setState({ s: "error", message: String(e), retry: true }),
    );
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, att, kind, noPreview, attempt]);

  useEffect(() => {
    root.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.altKey && !e.ctrlKey && !e.metaKey) {
        // Nos controles de áudio/vídeo as setas buscam no tempo.
        if ((e.target as HTMLElement)?.closest?.("audio, video, input, textarea")) return;
        e.preventDefault();
        e.stopPropagation();
        go(e.key === "ArrowLeft" ? -1 : 1);
      } else if (e.key === "Tab" && root.current) {
        // Mantém o Tab dentro do diálogo.
        const items = [...root.current.querySelectorAll<HTMLElement>("button:not(:disabled), [href], audio[controls], video[controls], [tabindex='0']")];
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === root.current)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close, go]);

  async function save(open: boolean) {
    setSaving(true);
    try {
      toast(`Salvo em ${await api.saveAttachment(id, att.index, open)}`, "success");
    } catch (e) {
      toast(`Não foi possível baixar ${att.name}: ${e}`, "error");
    } finally {
      setSaving(false);
    }
  }

  const many = attachments.length > 1;
  return (
    <div className="overlay pv-overlay" data-leaving={leaving || undefined} onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog preview" role="dialog" aria-modal="true" aria-labelledby="pv-title" ref={root} tabIndex={-1}>
        <header className="pv-head">
          {many && (
            <div className="pv-nav">
              <button type="button" className="icon-btn" aria-label="Anexo anterior" disabled={pos === 0} onClick={() => go(-1)}><ArrowLeft size={16} weight="bold" /></button>
              <button type="button" className="icon-btn" aria-label="Próximo anexo" disabled={pos === attachments.length - 1} onClick={() => go(1)}><ArrowRight size={16} weight="bold" /></button>
            </div>
          )}
          <div className="pv-title">
            <h2 id="pv-title" title={att.name}>{att.name}</h2>
            <p>{many && <span>{position(pos, attachments.length)} · </span>}{fmtSize(att.size)}</p>
          </div>
          <div className="pv-actions">
            <button type="button" className="btn small" disabled={saving} onClick={() => void save(false)} title="Salvar em Downloads" aria-label="Salvar">
              <DownloadSimple size={14} weight="bold" aria-hidden /><span className="pv-lbl">Salvar</span>
            </button>
            <button type="button" className="btn small" disabled={saving} onClick={() => void save(true)} title="Salvar e abrir com o programa padrão" aria-label="Salvar e abrir">
              <FolderOpen size={14} weight="bold" aria-hidden /><span className="pv-lbl">Salvar e abrir</span>
            </button>
            <button type="button" className="icon-btn pv-x" aria-label="Fechar" onClick={close}><X size={16} weight="bold" /></button>
          </div>
        </header>
        <div className="pv-body" aria-live="polite" aria-busy={state.s === "loading"}>
          {tooBig ? (
            <Notice title="Grande demais para visualizar" text={`Este anexo tem ${fmtSize(att.size)}; a visualização vai até ${fmtSize(PREVIEW_MAX)}. Salve para abrir.`} />
          ) : kind === "none" ? (
            <Notice title="Sem visualização" text="O RenanMail não mostra este tipo de arquivo. Salve para abrir no programa certo." />
          ) : state.s === "loading" ? (
            <p className="pv-status"><span className="pv-spin" aria-hidden />Carregando {att.name}…</p>
          ) : state.s === "error" ? (
            <Notice title="Não deu para abrir" text={state.message} retry={() => setAttempt((n) => n + 1)} />
          ) : (
            <Content key={`${att.index}:${attempt}`} state={state} att={att} onFail={(m) => setState({ s: "error", message: m, retry: false })} />
          )}
        </div>
      </div>
    </div>
  );
}

function Notice({ title, text, retry }: { title: string; text: string; retry?: () => void }) {
  return (
    <div className="pv-notice" role="status">
      <FileDashed size={40} weight="regular" aria-hidden />
      <h3>{title}</h3>
      <p>{text}</p>
      {retry && <button type="button" className="btn small" onClick={retry}>Tentar de novo</button>}
    </div>
  );
}

function Content({ state, att, onFail }: { state: Extract<State, { s: "ready" }>; att: Attachment; onFail: (m: string) => void }) {
  const { kind, url, bytes } = state;
  if (kind === "image" && url) return <img className="pv-img" src={url} alt={att.name} draggable={false} onError={() => onFail("A imagem está corrompida ou em um formato que este aparelho não mostra.")} />;
  if (kind === "audio" && url) return <audio className="pv-media" src={url} controls autoPlay={false} onError={() => onFail("Este aparelho não toca esse áudio.")} />;
  if (kind === "video" && url) return <video className="pv-media pv-video" src={url} controls playsInline onError={() => onFail("Este aparelho não toca esse vídeo.")} />;
  if (kind === "pdf") {
    return (
      <Suspense fallback={<p className="pv-status"><span className="pv-spin" aria-hidden />Preparando o leitor de PDF…</p>}>
        <PdfPages data={bytes} onError={onFail} />
      </Suspense>
    );
  }
  if (kind === "text") return <TextView bytes={bytes} />;
  return null;
}

/** Texto puro dentro de <pre>: HTML e outros formatos aparecem como código, nunca interpretados. */
function TextView({ bytes }: { bytes: Uint8Array }) {
  const { text, truncated } = useMemo(() => decodeText(bytes), [bytes]);
  return (
    <>
      <pre className="pv-text" tabIndex={0}>{text}</pre>
      {truncated && <p className="pv-note">Mostrando só o começo do arquivo. Salve para ver o resto.</p>}
    </>
  );
}
