// Chips de anexo da mensagem (conversa normal e bolhas): clicar pré-visualiza dentro do app; o ícone ao lado
// salva e abre; arrastar o chip leva o arquivo para fora.
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { DownloadSimple, FileImage, Paperclip } from "@phosphor-icons/react";
import { fmtSize } from "./format";
import type { Attachment } from "./api";
import "./preview.css";

// O diálogo (e o PDF.js dentro dele) só é baixado na primeira vez que alguém abre um anexo.
const AttachmentPreview = lazy(() => import("./AttachmentPreview"));

interface Props {
  id: number;
  attachments: Attachment[];
  /** Anexo sendo salvo ("id:índice"): o chip fica desabilitado. */
  saving: string | null;
  onSave: (id: number, a: Attachment) => void;
  onDrag: (e: React.PointerEvent, id: number, a: Attachment) => void;
}

export function Attachments({ id, attachments, saving, onSave, onDrag }: Props) {
  const [openAt, setOpenAt] = useState<number | null>(null);
  const chips = useRef<(HTMLButtonElement | null)[]>([]);
  const back = useRef<number | null>(null);

  // Ao fechar a visualização o foco volta ao chip do anexo que estava aberto.
  useEffect(() => {
    if (openAt === null && back.current !== null) {
      chips.current[back.current]?.focus();
      back.current = null;
    }
  }, [openAt]);

  return (
    <>
      <ul className="attachments" aria-label="Anexos">
        {attachments.map((a, i) => (
          <li key={a.index} className="attachment-item">
            <button type="button" className="chip attachment" ref={(el) => { chips.current[i] = el; }} disabled={saving === `${id}:${a.index}`}
              title={`Pré-visualizar ${a.name}`} onClick={() => setOpenAt(i)} onPointerDown={(e) => onDrag(e, id, a)}>
              {a.mime.startsWith("image/") ? <FileImage size={14} weight="bold" aria-hidden /> : <Paperclip size={14} weight="bold" aria-hidden />}
              <span className="chip-name">{a.name}</span>
              <span className="chip-size">{fmtSize(a.size)}</span>
            </button>
            <button type="button" className="icon-btn attachment-save" disabled={saving === `${id}:${a.index}`}
              title={`Salvar e abrir ${a.name}`} aria-label={`Salvar e abrir ${a.name}`} onClick={() => onSave(id, a)}>
              <DownloadSimple size={13} weight="bold" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {openAt !== null && (
        <Suspense fallback={null}>
          <AttachmentPreview id={id} attachments={attachments} start={openAt}
            onClose={(p) => { back.current = p; setOpenAt(null); }} />
        </Suspense>
      )}
    </>
  );
}
