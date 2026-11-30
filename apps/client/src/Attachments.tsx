// Chips de anexo da mensagem (conversa normal e bolhas): clique salva e abre; arrastar leva o arquivo para fora.
import { FileImage, Paperclip } from "@phosphor-icons/react";
import { fmtSize } from "./format";
import type { Attachment } from "./api";

interface Props {
  id: number;
  attachments: Attachment[];
  /** Anexo sendo salvo ("id:índice"): o chip fica desabilitado. */
  saving: string | null;
  onSave: (id: number, a: Attachment) => void;
  onDrag: (e: React.PointerEvent, id: number, a: Attachment) => void;
}

export function Attachments({ id, attachments, saving, onSave, onDrag }: Props) {
  return (
    <ul className="attachments" aria-label="Anexos">
      {attachments.map((a) => (
        <li key={a.index}>
          <button type="button" className="chip attachment" disabled={saving === `${id}:${a.index}`}
            title={`Salvar e abrir ${a.name}`} onClick={() => onSave(id, a)} onPointerDown={(e) => onDrag(e, id, a)}>
            {a.mime.startsWith("image/") ? <FileImage size={14} weight="bold" aria-hidden /> : <Paperclip size={14} weight="bold" aria-hidden />}
            <span className="chip-name">{a.name}</span>
            <span className="chip-size">{fmtSize(a.size)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
