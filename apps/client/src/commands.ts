// Comandos da barra do leitor (CommandBar), na ordem em que aparecem: o que cada botão faz sobre a seleção atual. Puro: tudo que depende do estado entra por `c`.
import { Archive, ArrowBendDoubleUpLeft, ArrowBendUpLeft, ArrowBendUpRight, ArrowSquareOut, Clock, EnvelopeSimple, EnvelopeSimpleOpen, FloppyDisk, FolderOpen, Paperclip, Printer, PushPin, ShieldWarning, Star, Tag, Trash } from "@phosphor-icons/react";
import type { Cmd } from "./CommandBar";
import { emlLabel } from "./forwardEml";
import type { MenuItem } from "./ContextMenu";
import type { MessageDetail, MessageSummary, Role } from "./api";

/** O WebView do Android não tem impressão por `window.print`. */
const ANDROID = /Android/i.test(navigator.userAgent);

export interface CommandContext {
  targets: MessageSummary[];
  current: MessageSummary | MessageDetail | null | undefined;
  hasCategories: boolean;
  canArchive: (m: MessageSummary) => boolean;
  canTrash: (m: MessageSummary) => boolean;
  archiveTo: (m: MessageSummary) => Role;
  act: (kind: "reply" | "replyAll" | "forward") => Promise<unknown> | void;
  remove: (ms: MessageSummary[]) => void;
  archive: (ms: MessageSummary[]) => void;
  markSeen: (ms: MessageSummary[], seen: boolean) => unknown;
  toggleStar: (ms: MessageSummary[], on?: boolean) => unknown;
  togglePin: (ms: MessageSummary[]) => unknown;
  moveItems: (ms: MessageSummary[]) => MenuItem[];
  snoozeItems: (ms: MessageSummary[]) => MenuItem[];
  categoryItems: (ms: MessageSummary[]) => MenuItem[];
  saveEml: (id: number) => unknown;
  reportPhishing: (ms: MessageSummary[]) => void;
  canReport: (m: MessageSummary) => boolean;
  /** Quantas mensagens iriam como anexo (marcadas, ou só a aberta). */
  emlCount: number;
  forwardEml: () => void;
  /** Abre a mensagem numa janela própria (só desktop, só na janela principal). */
  openWindow?: (id: number) => void;
}

/** Botões que o usuário pode esconder da barra e do "Mais" (Configurações > Aparência). */
export const TOOLBAR_ITEMS: [string, string][] = [
  ["archive", "Arquivar"], ["delete", "Excluir"], ["snooze", "Adiar"], ["reply", "Responder"], ["replyAll", "Responder a todos"],
  ["forward", "Encaminhar"], ["fwdEml", "Encaminhar como anexo"], ["flag", "Sinalizar"], ["pin", "Fixar"], ["move", "Mover"], ["read", "Marcar lida/não lida"], ["cats", "Categorias"],
  ...(!ANDROID ? [["print", "Imprimir"] as [string, string]] : []), ["eml", "Salvar .eml"], ["popout", "Abrir em nova janela"], ["phish", "Relatar phishing"],
];
export const hiddenTools = (v: string | undefined) => new Set((v ?? "").split(",").filter(Boolean));

export function buildCommands(c: CommandContext): Cmd[] {
  const { targets, current, canArchive, canTrash, archiveTo, act, remove, archive, markSeen, toggleStar, togglePin, moveItems, snoozeItems, categoryItems, saveEml } = c;
  const none = targets.length === 0;
  return [
    { id: "archive", label: targets.length && targets.some(canArchive) && archiveTo(targets.find(canArchive)!) === "inbox" ? "Mover para a entrada" : "Arquivar", icon: Archive, group: 1, kbd: "E", disabled: !targets.some(canArchive), run: () => archive(targets) },
    { id: "delete", label: targets.length && targets.every((m) => m.role === "trash") ? "Excluir de vez" : "Excluir", icon: Trash, group: 1, kbd: "Delete", disabled: !targets.some(canTrash), run: () => remove(targets) },
    { id: "snooze", label: "Adiar", icon: Clock, group: 1, disabled: none, menu: () => snoozeItems(targets) },
    { id: "reply", label: "Responder", icon: ArrowBendUpLeft, group: 2, kbd: "Ctrl+R", disabled: !current, run: () => void act("reply") },
    { id: "replyAll", label: "Responder a todos", icon: ArrowBendDoubleUpLeft, group: 2, kbd: "Ctrl+Shift+R", disabled: !current, run: () => void act("replyAll") },
    { id: "forward", label: "Encaminhar", icon: ArrowBendUpRight, group: 2, kbd: "Ctrl+F", disabled: !current, run: () => void act("forward") },
    { id: "flag", label: "Sinalizar", icon: Star, group: 3, kbd: "Insert", disabled: none, pressed: !none && targets.every((m) => m.flagged), run: () => void toggleStar(targets, true) },
    { id: "pin", label: "Fixar", icon: PushPin, group: 3, kbd: "P", disabled: none, pressed: !none && targets.every((m) => m.pinned), run: () => void togglePin(targets) },
    { id: "move", label: "Mover", icon: FolderOpen, group: 3, disabled: none, menu: () => moveItems(targets) },
    { id: "fwdEml", label: emlLabel(c.emlCount), icon: Paperclip, group: 4, extra: true, disabled: c.emlCount === 0, run: () => c.forwardEml() },
    targets.length && targets.every((m) => m.seen)
      ? { id: "read", label: "Marcar não lida", icon: EnvelopeSimple, group: 4, extra: true, kbd: "Ctrl+U", run: () => void markSeen(targets, false) }
      : { id: "read", label: "Marcar lida", icon: EnvelopeSimpleOpen, group: 4, extra: true, kbd: "Ctrl+Q", disabled: none, run: () => void markSeen(targets, true) },
    ...(c.hasCategories ? [{ id: "cats", label: "Categorias", icon: Tag, group: 4, extra: true, disabled: none, menu: () => categoryItems(targets) }] : []),
    ...(!ANDROID ? [{ id: "print", label: "Imprimir", icon: Printer, group: 4, extra: true, disabled: !current, run: () => window.print() }] : []),
    { id: "eml", label: "Salvar .eml", icon: FloppyDisk, group: 4, extra: true, disabled: !current, run: () => current && void saveEml(current.id) },
    ...(c.openWindow ? [{ id: "popout", label: "Abrir em nova janela", icon: ArrowSquareOut, group: 4, extra: true, kbd: "Ctrl+Shift+O", disabled: !current, run: () => current && c.openWindow?.(current.id) }] : []),
    { id: "phish", label: "Relatar phishing", icon: ShieldWarning, group: 4, extra: true, disabled: !targets.some(c.canReport), run: () => c.reportPhishing(targets) },
  ];
}
