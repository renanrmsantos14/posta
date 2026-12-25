// O que o leitor mostra além do corpo (`MessageDetail.extras`): convite, aviso de formato e e-mail encaminhado como anexo.
import { useState, type ReactNode } from "react";
import { ArrowBendUpRight, CalendarPlus, CaretDown, DownloadSimple } from "@phosphor-icons/react";
import { fmtLong } from "./dates";
import { HtmlBody, hasRemoteImages, type BodyContext } from "./HtmlBody";
import { inviteWhen } from "./invite";
import { TextBody } from "./TextBody";
import type { Attachment, InnerMessage, Invite, MessageDetail } from "./api";

interface SaveProps {
  d: MessageDetail;
  /** Anexo sendo salvo ("id:índice"). */
  saving: string | null;
  onSave: (id: number, a: Attachment) => void;
}

function InviteCard({ d, invite, saving, onSave }: SaveProps & { invite: Invite }) {
  const when = inviteWhen(invite);
  const cancelled = invite.method === "CANCEL";
  const reply = invite.method === "REPLY";
  // O botão salva e abre, e o nome vem do remetente: um "convite" chamado `x.exe` não pode ser executado daqui.
  const file = d.attachments.find((a) => a.index === invite.attachment && /\.ics$/i.test(a.name));
  const organizer = invite.organizer_name || invite.organizer_addr;
  const people = [
    organizer && `Organizador: ${organizer}`,
    invite.attendees > 0 && `${invite.attendees} ${invite.attendees === 1 ? "participante" : "participantes"}`,
  ].filter(Boolean).join(" · ");
  return (
    <section className="invite" aria-label={cancelled ? "Convite cancelado" : "Convite"} data-cancelled={cancelled || undefined}>
      {when && (
        <div className="invite-date" aria-hidden>
          <b>{when.day}</b>
          <span>{when.month}</span>
        </div>
      )}
      <div className="invite-info">
        {cancelled && <p className="invite-state">Cancelado</p>}
        {reply && <p className="invite-state">Resposta a um convite</p>}
        <h2 className="invite-title">{invite.summary || "(sem título)"}</h2>
        {when && <p>{when.text}</p>}
        {invite.location && <p className="invite-sub">{invite.location}</p>}
        {people && <p className="invite-sub">{people}</p>}
        {file && !cancelled && !reply && (
          <button type="button" className="btn invite-add" disabled={saving === `${d.id}:${file.index}`} onClick={() => onSave(d.id, file)}>
            <CalendarPlus size={15} weight="bold" aria-hidden /> Adicionar ao calendário
          </button>
        )}
      </div>
    </section>
  );
}

function TnefNotice({ d, saving, onSave }: SaveProps) {
  // Também salva e abre: só `.dat`, `.tnef` ou sem extensão, para o nome do remetente não escolher um executável.
  const file = d.attachments.find((a) =>
    (/^application\/(vnd\.)?ms-tnef$/i.test(a.mime) || a.name.toLowerCase() === "winmail.dat") && /^[^.]*$|\.(dat|tnef)$/i.test(a.name));
  return (
    <div className="img-banner notice" role="status">
      <span>O conteúdo desta mensagem veio num formato do Outlook (winmail.dat) que o app ainda não abre. Salve o anexo para abrir em outro programa.</span>
      {file && (
        <button type="button" className="btn" disabled={saving === `${d.id}:${file.index}`} onClick={() => onSave(d.id, file)}>
          <DownloadSimple size={15} weight="bold" aria-hidden /> Salvar anexo
        </button>
      )}
    </div>
  );
}

/** Acima dos anexos: convite e aviso. */
export function ExtrasTop(p: SaveProps) {
  const { invite, notice } = p.d.extras ?? {};
  return (
    <>
      {invite && <InviteCard {...p} invite={invite} />}
      {notice === "tnef" && <TnefNotice {...p} />}
    </>
  );
}

/** O e-mail do Google abaixo do cartão, recolhido: além de repetir os dados, traz os links de resposta, a videochamada e a descrição. */
export function InviteMail({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-fold">
      <button type="button" className="btn ghost small text-fold-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <CaretDown size={13} weight="bold" aria-hidden /> {open ? "Esconder e-mail do convite" : "Responder e ver detalhes no e-mail do convite"}
      </button>
      {/* Fica montado, recolhido por altura: a impressão sai com ele, e com `display: none` o leitor de HTML mediria zero. */}
      <div className="invite-mail" data-open={open || undefined}>{children}</div>
    </div>
  );
}

interface InnerProps {
  d: MessageDetail;
  /** Só o "Mostrar imagens" desta mensagem libera a rede na de dentro: remetente confiável não vale para HTML de terceiro. */
  remote: boolean;
  /** A faixa de imagens da mensagem de fora já está na tela. */
  bannerAbove: boolean;
  onShowImages: (id: number) => void;
  onContext?: BodyContext;
}

function Inner({ m, remote, onContext }: { m: InnerMessage; remote: boolean; onContext?: BodyContext }) {
  return (
    <section className="fwd" aria-label="Mensagem encaminhada">
      <p className="fwd-label"><ArrowBendUpRight size={15} weight="bold" aria-hidden /> Mensagem encaminhada</p>
      <h2 className="fwd-subject">{m.subject || "(sem assunto)"}</h2>
      <div className="fwd-from">
        <p>
          <b>{m.from_name || m.from_addr || "(sem remetente)"}</b>
          {m.from_name && <span>{m.from_addr}</span>}
        </p>
        {m.date > 0 && <time dateTime={new Date(m.date * 1000).toISOString()}>{fmtLong.format(new Date(m.date * 1000))}</time>}
      </div>
      {m.body_html ? <HtmlBody html={m.body_html} remote={remote} onContext={onContext} /> : <TextBody text={m.body_text} />}
    </section>
  );
}

/** Abaixo do corpo: as mensagens que vieram dentro desta, já abertas. */
export function InnerMessages({ d, remote, bannerAbove, onShowImages, onContext }: InnerProps) {
  const inner = d.extras?.inner;
  if (!inner?.length) return null;
  return (
    <>
      {!remote && !bannerAbove && inner.some((m) => hasRemoteImages(m.body_html)) && (
        <div className="img-banner fwd-banner" role="status">
          <span>Imagens remotas bloqueadas na mensagem encaminhada.</span>
          <button type="button" className="btn" onClick={() => onShowImages(d.id)}>Mostrar imagens</button>
        </div>
      )}
      {inner.map((m, i) => <Inner key={`${d.id}:${i}`} m={m} remote={remote} onContext={onContext} />)}
    </>
  );
}
