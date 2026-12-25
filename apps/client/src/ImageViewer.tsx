// Foto do corpo ampliada (diálogo modal do sistema: foco preso, Esc fecha, fundo inerte) e o caminho de salvar.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DownloadSimple, X } from "@phosphor-icons/react";
import { api } from "./api";
import { toast } from "./toast";

export interface BodyImage {
  /** Sempre `data:image/…;base64,` (ver `bodyImage`). */
  src: string;
  /** `alt` da imagem: costuma ser o nome do arquivo. */
  name: string;
}

// Os tipos que o `save_image` reconhece pelo conteúdo. SVG fica de fora: não se grava.
const DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|x-ms-bmp|x-icon|vnd\.microsoft\.icon);base64,/i;

/** Imagem do e-mail que dá para ampliar e salvar: embutida, de um tipo que o app grava. */
export function bodyImage(el: EventTarget | null): BodyImage | null {
  // `instanceof HTMLImageElement` falha: o elemento é do realm do iframe.
  const img = el as HTMLImageElement | null;
  if (img?.tagName !== "IMG") return null;
  const src = img.getAttribute("src")?.trim() ?? "";
  return DATA_IMAGE.test(src) ? { src, name: img.alt.trim() } : null;
}

/** `notify`: o visualizador mostra o aviso nele mesmo, porque o toast fica atrás do diálogo modal. */
export async function saveImage({ src, name }: BodyImage, notify: (text: string, kind: "success" | "error") => void = toast) {
  try {
    const raw = atob(src.slice(src.indexOf(",") + 1).replace(/\s+/g, ""));
    const data = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i);
    // Barra no `alt` é texto ("Promoção 24/12"), não pasta: o núcleo ficaria só com o que vem depois dela.
    notify(`Salvo em ${await api.saveImage(name.replace(/[/\\]/g, "-"), data)}`, "success");
  } catch (e) {
    notify(`Não foi possível salvar a imagem: ${String(e)}`, "error");
  }
}

/** Clique no escuro em volta da foto: o `<img>` ocupa a área toda (`object-fit: contain`), então vale o retângulo desenhado. */
function outsidePicture(e: React.MouseEvent) {
  const t = e.target as Element;
  if (t.closest("button")) return false;
  if (!(t instanceof HTMLImageElement)) return true;
  const r = t.getBoundingClientRect();
  const scale = Math.min(r.width / t.naturalWidth, r.height / t.naturalHeight);
  return Math.abs(e.clientX - r.x - r.width / 2) > (t.naturalWidth * scale) / 2
    || Math.abs(e.clientY - r.y - r.height / 2) > (t.naturalHeight * scale) / 2;
}

export function ImageViewer({ image, onClose }: { image: BodyImage; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState("");
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    closeButton.current?.focus();
    return () => d.close();
  }, []);
  return createPortal(
    // `role` escrito: é por ele que os atalhos do app ignoram as teclas daqui (`ownsKeys`).
    <dialog ref={ref} className="viewer" role="dialog" aria-label={image.name ? `Imagem ${image.name}` : "Imagem ampliada"}
      onCancel={(e) => { e.preventDefault(); onClose(); }} onContextMenu={(e) => e.stopPropagation()}
      onClick={(e) => { if (outsidePicture(e)) onClose(); }}
      // O Tab do diálogo modal escapa para a página, e ali o Delete apagaria a mensagem de trás.
      onKeyDown={(e) => {
        if (e.key !== "Tab") return;
        e.preventDefault();
        (document.activeElement === closeButton.current ? saveButton : closeButton).current?.focus();
      }}>
      <div className="viewer-bar">
        <p className="viewer-status" role="status">{status}</p>
        <button ref={saveButton} type="button" className="btn" onClick={() => void saveImage(image, setStatus)}><DownloadSimple size={15} weight="bold" aria-hidden /> Salvar imagem</button>
        <button ref={closeButton} type="button" className="icon-btn" aria-label="Fechar" title="Fechar (Esc)" onClick={onClose}><X size={18} weight="bold" /></button>
      </div>
      <img src={image.src} alt={image.name || "Imagem da mensagem"} />
    </dialog>,
    document.body,
  );
}
