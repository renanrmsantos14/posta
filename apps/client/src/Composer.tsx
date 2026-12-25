// Escrever e responder. Painel fixo, sem cobrir a mensagem que está sendo respondida.
// Salva sozinho como rascunho (debounce de 1,5 s); Esc e X guardam o rascunho e fecham, a lixeira descarta
// (com confirmação se há texto). Ctrl/Cmd+Enter envia.
// O corpo é o editor formatado (editor/RichEditor); `draft.html` é a fonte e `draft.body` o texto simples derivado.
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowSquareOut, ArrowsIn, ArrowsOut, ChatTeardropText, Check, Clock, GearSix, Microphone, Minus, File as FileIcon, Paperclip, PaperPlaneTilt, Signature as SignatureIcon, Trash, X } from "@phosphor-icons/react";
import { aliasLines } from "./aliases";
import { api, isTauri, type Account, type Draft, type OutAttachment, type Settings } from "./api";
import { dictate, DICTATION_KEY, DICTATION_TIP, dictationPlatform, forcedPlatform, isDictationShortcut, tooSoon, trackBodySelection } from "./dictation";
import { fmtSize } from "./format";
import { Recipients } from "./Recipients";
import { composerIn } from "./motion";
import { htmlToText, nodeToText, outgoingHtml, QUOTE_CLASS, sanitizeHtml, SIGNATURE_CLASS, textToHtml } from "./richtext";
import { toast } from "./toast";
import { type Template } from "./productivity";
import { parseComposeFont } from "./editor/fonts";
import { Popover } from "./editor/Popover";
import { RichEditor, type RichEditorHandle } from "./editor/RichEditor";
import { defaultSignature, parseSignatures, signatureBlock, signaturesFor, type Signature, type SigKind } from "./signatures";
import { useDismiss, WhenMenu } from "./WhenMenu";

export interface ComposeInit extends Draft {
  title: string;
  /** Voltou de um envio desfeito ou com falha: conta como alterado. */
  restored?: boolean;
  /** Rascunho salvo que este painel continua; ausente = o painel cria um id novo. */
  draftId?: string;
  /** Mensagem nova ou resposta/encaminhamento: decide a assinatura padrão ao trocar de conta. */
  kind?: SigKind;
  /** Id da assinatura que já veio no corpo (vazio = nenhuma; ausente = rascunho retomado, não se sabe). */
  sig?: string;
}

interface Props {
  init: ComposeInit;
  accounts: Account[];
  /** Para os remetentes alternativos (`aliases:<conta>`). */
  settings: Settings;
  onSend: (draft: ComposeInit) => void;
  /** Agenda o envio para `at` (Unix). Resolve quando o app guardou; rejeita com o motivo (o painel continua aberto). */
  onSchedule: (draft: ComposeInit, at: number) => Promise<void>;
  /** Respostas prontas para inserir no corpo. */
  templates: Template[];
  onDiscard: () => void;
  /** Abre Configurações, Assinaturas. */
  onManageSignatures: () => void;
  /** "Destacar": leva a escrita para uma janela própria (só desktop, só na janela principal). */
  onPopOut?: (draft: ComposeInit & { draftId: string }) => void;
}

/** HTML inicial: o do rascunho/resposta, ou o texto simples (rascunhos antigos) convertido. */
const initialHtml = (i: Draft) => (i.html?.trim() ? sanitizeHtml(i.html) : textToHtml(i.body));

const EXIT_MS = 150;
const AUTOSAVE_MS = 1500;
const mac = /Mac|iPhone|iPad/.test(navigator.platform);

/** Bytes do arquivo a partir do base64. */
const b64Size = (data: string) => Math.floor((data.length * 3) / 4) - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);

/** Limite do total anexado, com as imagens do corpo (o servidor recusa acima de 25 MB). */
const MAX_BYTES = 25 * 1024 * 1024;
const INLINE_IMAGE = /src="data:image\/[a-z]+;base64,([^"]*)"/g;

/** Bytes das imagens embutidas no corpo: no envio viram partes da mensagem, como os anexos. */
function inlineBytes(html: string): number {
  let sum = 0;
  for (const m of html.matchAll(INLINE_IMAGE)) sum += b64Size(m[1]);
  return sum;
}

/** A assinatura de quem escreve: a de uma mensagem citada não conta. */
const ownSignature = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>(`.${SIGNATURE_CLASS}`)).find((s) => !s.closest(`blockquote, .${QUOTE_CLASS}`));

/**
 * Troca a assinatura do corpo (a de quem escreve, não a de uma mensagem citada). Sem assinatura no corpo, a nova entra
 * antes da mensagem original ou, em mensagem nova, no fim.
 */
function swapSignature(root: HTMLElement, block: string) {
  const old = ownSignature(root);
  const holder = document.createElement("template");
  holder.innerHTML = sanitizeHtml(block);
  if (old) {
    if (block) return old.replaceWith(holder.content);
    // Sem assinatura: some também a linha em branco que a separava da original.
    const gap = old.nextElementSibling;
    if (gap?.nextElementSibling?.classList.contains(QUOTE_CLASS) && gap.innerHTML.toLowerCase() === "<br>") gap.remove();
    return old.remove();
  }
  if (!block) return;
  const quote = Array.from(root.children).find((c) => c.classList.contains(QUOTE_CLASS));
  if (!quote) return root.append(holder.content);
  const gap = document.createElement("div");
  gap.append(document.createElement("br"));
  root.insertBefore(holder.content, quote);
  root.insertBefore(gap, quote);
}

/** Cada destinatário precisa ter algo@algo. */
function badAddress(list: string): string | undefined {
  return list.split(/[,;]/).map((s) => s.trim()).filter(Boolean).find((s) => !/[^\s<@]+@[^\s>@]+\.[^\s>@]+/.test(s));
}

function invalidRecipient(to: string): string | null {
  if (!to.split(/[,;]/).some((s) => s.trim())) return "Informe para quem vai a mensagem.";
  const bad = badAddress(to);
  return bad ? `Endereço inválido: ${bad}` : null;
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(",") + 1));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function Composer({ init, accounts, settings, onSend, onSchedule, templates, onDiscard, onManageSignatures, onPopOut }: Props) {
  const [base] = useState(() => { const html = initialHtml(init); return { html, body: htmlToText(html) }; });
  const [draft, setDraft] = useState<ComposeInit>(() => ({ ...init, ...base }));
  /** Arquivo do sistema passando por cima do compositor: realça e, ao soltar, anexa. */
  const [fileOver, setFileOver] = useState(false);
  const [error, setError] = useState("");
  const [errorKey, setErrorKey] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [showCc, setShowCc] = useState(!!init.cc);
  const [showBcc, setShowBcc] = useState(!!init.bcc);
  const [maxed, setMaxed] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [attachNote, setAttachNote] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const editor = useRef<RichEditorHandle>(null);
  // Ditado do sistema (Windows/Android): lembra onde o cursor estava no corpo e evita ativar duas vezes seguidas.
  const dictation = useRef({ platform: dictationPlatform(navigator.userAgent, isTauri, forcedPlatform()), range: null as Range | null, last: { at: 0 } }).current;
  useEffect(() => { const root = editor.current?.root(); return root ? trackBodySelection(root, dictation) : undefined; }, [dictation]);
  function dictar() {
    const root = editor.current?.root();
    if (!root || !dictation.platform || tooSoon(dictation.last, Date.now())) return;
    dictate(root, dictation, dictation.platform, isTauri).then(
      (r) => { if (r === "simulated") toast("Ditado simulado (modo de exemplo)."); },
      (e: Error) => toast(e.message, "error"),
    );
  }
  const [sigId, setSigId] = useState(init.sig);
  const font = useMemo(() => parseComposeFont(settings.composeFont), [settings.composeFont]);
  const signatures = useMemo(() => parseSignatures(settings), [settings]);
  // Rascunho retomado não guarda o tipo: encaminhamento não tem `reply_to`, mas tem a mensagem original no corpo.
  const kind: SigKind = init.kind ?? (init.reply_to !== null || init.html?.includes(`class="${QUOTE_CLASS}"`) ? "reply" : "fresh");
  const [draftId] = useState(() => init.draftId ?? crypto.randomUUID());
  const [saved, setSaved] = useState(false);
  /** Última versão gravada; evita regravar o mesmo texto. */
  const savedKey = useRef("");

  const dirty = !!init.restored || draft.to !== init.to || draft.subject !== init.subject || draft.html !== base.html
    || (draft.cc ?? "") !== (init.cc ?? "") || (draft.bcc ?? "") !== (init.bcc ?? "")
    || (draft.attachments?.length ?? 0) !== (init.attachments?.length ?? 0);
  /** Cada conta e, logo abaixo, os remetentes alternativos dela. */
  const senders = accounts.flatMap((a) => [
    { value: `${a.id}|`, label: a.username },
    ...aliasLines(settings[`aliases:${a.id}`]).map((al) => ({ value: `${a.id}|${al}`, label: al })),
  ]);
  const files = draft.attachments ?? [];
  const inline = useMemo(() => inlineBytes(draft.html ?? ""), [draft.html]);
  const total = files.reduce((n, f) => n + b64Size(f.data), 0) + inline;

  // Resposta: cursor no topo do corpo, acima da citação. Nova: começa pelo destinatário.
  useEffect(() => {
    if (init.reply_to !== null && init.to) editor.current?.focus("start");
    else toRef.current?.focus();
  }, [init]);

  const isBlank = !draft.to.trim() && !draft.subject.trim() && !draft.body.trim();
  const latest = useRef(draft);
  latest.current = draft;

  /** Grava o rascunho atual; texto todo em branco apaga o rascunho. Devolve false se não gravou. */
  async function persist(): Promise<boolean> {
    const d = latest.current;
    const key = JSON.stringify([d.account, d.to, d.cc, d.bcc, d.subject, d.html]);
    if (key === savedKey.current) return true;
    try {
      if (!d.to.trim() && !d.subject.trim() && !d.body.trim()) await api.deleteDraft(draftId);
      else await api.saveDraft({ id: draftId, account: d.account, reply_to: d.reply_to, to: d.to, cc: d.cc ?? "", bcc: d.bcc ?? "", subject: d.subject, body: d.body, html: d.html ?? "" });
      savedKey.current = key;
      setSaved(!!(d.to.trim() || d.subject.trim() || d.body.trim()));
      return true;
    } catch (e) {
      toast(`Não consegui salvar o rascunho: ${e}`, "error");
      return false;
    }
  }

  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => { persist(); }, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [draft.account, draft.to, draft.cc, draft.bcc, draft.subject, draft.html, dirty]);

  // Janela escondida ou fechando: não espera o debounce.
  useEffect(() => {
    const flush = () => { if (document.visibilityState === "hidden" && dirty) persist(); };
    document.addEventListener("visibilitychange", flush);
    return () => document.removeEventListener("visibilitychange", flush);
  });

  // Painel substituído ou desmontado com texto ainda no debounce (exceto descarte): grava antes de sumir.
  const skipFlush = useRef(false);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => () => { if (dirtyRef.current && !skipFlush.current) persist(); }, []);

  /** Fecha guardando o texto: só sai se a gravação deu certo (nunca perde o que foi digitado). */
  async function saveAndClose() {
    if (!dirty || isBlank) return leave(onDiscard);
    if (!(await persist())) return;
    toast("Rascunho salvo", "info");
    leave(onDiscard);
  }

  function discard() {
    skipFlush.current = true;
    api.deleteDraft(draftId).catch(() => {});
    leave(onDiscard);
  }

  function leave(then: () => void) {
    setLeaving(true);
    setTimeout(then, EXIT_MS);
  }

  function requestClose() {
    saveAndClose();
  }

  /** Grava o rascunho e passa tudo (com anexos) para a janela nova; este painel fecha sem descartar nada. */
  async function popOut() {
    if (!onPopOut || !(await persist())) return;
    const d = latest.current;
    skipFlush.current = true;
    leave(() => onPopOut({ ...d, draftId }));
  }

  function requestDiscard() {
    if (dirty && !isBlank) setConfirming(true);
    else discard();
  }

  /** Confere os destinatários; devolve a mensagem pronta para sair, ou null (e mostra o erro). */
  function ready(): ComposeInit | null {
    // `latest` já traz o chip recém-confirmado, que o render ainda não refletiu.
    const draft = latest.current;
    const problem = invalidRecipient(draft.to);
    if (problem) {
      setError(problem);
      setErrorKey((k) => k + 1);
      toRef.current?.focus();
      return null;
    }
    const badCopy = badAddress(draft.cc ?? "") ?? badAddress(draft.bcc ?? "");
    if (badCopy) {
      if (badAddress(draft.cc ?? "")) setShowCc(true); else setShowBcc(true);
      setError(`Endereço inválido: ${badCopy}`);
      setErrorKey((k) => k + 1);
      return null;
    }
    if (total > MAX_BYTES) {
      setError("A mensagem passa de 25 MB com os anexos e as imagens do texto. Remova ou reduza algum deles.");
      setErrorKey((k) => k + 1);
      return null;
    }
    return { ...draft, html: outgoingHtml(draft.html ?? "", font), draftId };
  }

  function send() {
    const out = ready();
    if (out) leave(() => onSend(out));
  }

  async function schedule(at: number) {
    const out = ready();
    if (!out) return;
    try {
      await onSchedule(out, at);
    } catch (e) {
      setError(`Não foi possível agendar: ${e}`);
      setErrorKey((k) => k + 1);
    }
  }

  /** Insere a resposta pronta onde está o cursor (sem cursor no texto, no começo). */
  const insertTemplate = (t: Template) => editor.current?.insertHtml(textToHtml(t.body));

  /** Põe a assinatura escolhida no lugar da atual (vazio = sem assinatura). */
  function applySignature(sig: Signature | undefined) {
    setSigId(sig?.id ?? "");
    editor.current?.mutate((root) => swapSignature(root, sig ? signatureBlock(sig.html) : ""));
  }

  /** Outra conta em "De": entra a assinatura padrão dela. Outro remetente da mesma conta não mexe no texto. */
  function changeSender(value: string) {
    const [account, ...from] = value.split("|");
    const moved = account !== latest.current.account;
    set("account", account);
    set("from", from.join("|") || undefined);
    if (!moved) return;
    // Rascunho retomado não diz qual assinatura estava em uso: se a pessoa a tirou do texto, ela não volta sozinha.
    const root = editor.current?.root();
    if (sigId === undefined && root && !ownSignature(root)) return;
    const next = defaultSignature(settings, account, kind);
    if ((next?.id ?? "") !== (sigId ?? "")) applySignature(next);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dictation.platform && isDictationShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
        dictar();
      } else if (e.key === "Escape") {
        // Lista de sugestões e painéis do editor tratam o próprio Esc; com as Configurações por cima (abertas pelo
        // "Gerenciar assinaturas…"), o Esc fecha só elas e a mensagem continua aqui.
        if (document.querySelector(".suggest-list, .pop:not([data-leaving]), .settings-page")) return;
        e.stopPropagation();
        if (confirming) setConfirming(false);
        else requestClose();
      } else if (e.key === "Enter" && (mac ? e.metaKey : e.ctrlKey)) {
        e.preventDefault();
        e.stopPropagation();
        (document.activeElement as HTMLElement | null)?.blur();
        send();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const set = <K extends keyof ComposeInit>(k: K, v: ComposeInit[K]) => {
    latest.current = { ...latest.current, [k]: v };
    setDraft((d) => ({ ...d, [k]: v }));
    setSaved(false);
    if (k === "to" || k === "cc" || k === "bcc") setError("");
  };

  function onEditorChange(html: string, root: HTMLDivElement) {
    const body = nodeToText(root);
    latest.current = { ...latest.current, html, body };
    setDraft((d) => ({ ...d, html, body }));
    setSaved(false);
  }

  async function addFiles(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (fileRef.current) fileRef.current.value = "";
    let sum = total;
    const added: OutAttachment[] = [];
    const refused: string[] = [];
    for (const f of picked) {
      if (sum + f.size > MAX_BYTES) { refused.push(f.name); continue; }
      try {
        added.push({ name: f.name, mime: f.type || "application/octet-stream", data: await readBase64(f) });
        sum += f.size;
      } catch {
        refused.push(f.name);
      }
    }
    if (added.length) setDraft((d) => ({ ...d, attachments: [...(d.attachments ?? []), ...added] }));
    setAttachNote(refused.length ? `Não anexado (limite de 25 MB no total ou falha na leitura): ${refused.join(", ")}` : "");
  }

  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  const fileDrop = {
    onDragOver: (e: React.DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setFileOver(true); },
    // WebKit não informa `relatedTarget` no dragleave: vale a posição do ponteiro contra a caixa do compositor.
    onDragLeave: (e: React.DragEvent) => {
      const r = e.currentTarget.getBoundingClientRect();
      if (e.clientX <= r.left || e.clientX >= r.right || e.clientY <= r.top || e.clientY >= r.bottom) setFileOver(false);
    },
    onDrop: (e: React.DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); setFileOver(false); void addFiles(e.dataTransfer.files); },
  };

  const removeFile = (i: number) => {
    setDraft((d) => ({ ...d, attachments: (d.attachments ?? []).filter((_, j) => j !== i) }));
    setAttachNote("");
  };

  return (
    <section ref={composerIn} className="composer" role="dialog" aria-labelledby="composer-title" data-leaving={leaving || undefined} data-max={maxed || undefined} data-min={minimized || undefined} data-fileover={fileOver || undefined} {...fileDrop}>
      <header className="composer-head">
        <h2 id="composer-title" onDoubleClick={() => setMinimized((m) => !m)}>{draft.title}</h2>
        <div className="composer-win">
          {onPopOut && (
            <button type="button" className="icon-btn" aria-label="Destacar em nova janela" title="Destacar em nova janela" onClick={() => void popOut()}>
              <ArrowSquareOut size={16} weight="bold" />
            </button>
          )}
          <button type="button" className="icon-btn" data-win aria-label={minimized ? "Restaurar" : "Minimizar"} title={minimized ? "Restaurar" : "Minimizar"}
            onClick={() => { setMinimized((m) => !m); setMaxed(false); }}>
            <Minus size={16} weight="bold" />
          </button>
          <button type="button" className="icon-btn" data-win aria-label={maxed ? "Reduzir" : "Maximizar"} title={maxed ? "Reduzir" : "Maximizar"}
            onClick={() => { setMaxed((m) => !m); setMinimized(false); }}>
            {maxed ? <ArrowsIn size={16} weight="bold" /> : <ArrowsOut size={16} weight="bold" />}
          </button>
          <button type="button" className="icon-btn" aria-label="Fechar" onClick={requestClose}>
            <X size={16} weight="bold" />
          </button>
        </div>
      </header>

      <div className="composer-cmd" role="toolbar" aria-label="Ações da mensagem">
        <button type="button" className="btn primary" onClick={send}>
          <PaperPlaneTilt size={15} weight="fill" /> Enviar
        </button>
        <WhenMenu label="Enviar mais tarde" className="icon-btn" onPick={schedule}>
          <Clock size={16} weight="bold" />
        </WhenMenu>
        <span className="cmd-sep" aria-hidden />
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => void addFiles(e.target.files)} />
        <button type="button" className="icon-btn" aria-label="Anexar arquivos" title="Anexar arquivos"
          onClick={() => fileRef.current?.click()}>
          <Paperclip size={16} weight="bold" />
        </button>
        {dictation.platform && (
          <button type="button" className="icon-btn" aria-label="Ditar" title={`${DICTATION_TIP[dictation.platform]} (${DICTATION_KEY})`}
            onMouseDown={(e) => e.preventDefault()} onClick={dictar}>
            <Microphone size={16} weight="bold" />
          </button>
        )}
        <TemplateMenu templates={templates} onPick={insertTemplate} />
        <SignatureMenu list={signaturesFor(signatures, draft.account)} current={sigId} onPick={applySignature} onManage={() => { setMinimized(true); setMaxed(false); onManageSignatures(); }} />
        <select className="imp-select" aria-label="Importância" title="Importância" value={draft.importance ?? "normal"}
          onChange={(e) => set("importance", e.target.value === "normal" ? undefined : (e.target.value as "high" | "low"))}>
          <option value="normal">Importância normal</option>
          <option value="high">Importância alta</option>
          <option value="low">Importância baixa</option>
        </select>
        {saved && <span className="draft-saved" role="status">Rascunho salvo</span>}
        <button type="button" className="icon-btn push" aria-label="Descartar rascunho" title="Descartar rascunho" onClick={requestDiscard}>
          <Trash size={16} weight="bold" />
        </button>
      </div>

      <div className="composer-fields">
        {senders.length > 1 ? (
          <label className="line">
            <span>De</span>
            <select aria-label="De" value={`${draft.account}|${draft.from ?? ""}`}
              onChange={(e) => changeSender(e.target.value)}>
              {senders.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
        ) : (
          <div className="line from-line">
            <span>De</span>
            <span className="from-value">{accounts.find((a) => a.id === draft.account)?.username}</span>
          </div>
        )}
        <Recipients label="Para" value={draft.to} onChange={(v) => set("to", v)} placeholder="nome@exemplo.com"
          invalid={!!error} inputRef={toRef} own={accounts.map((a) => a.username)}
          trailing={(!showCc || !showBcc) && (
            <span className="cc-toggles">
              {!showCc && <button type="button" className="btn ghost small cc-toggle" onClick={() => setShowCc(true)}>Cc</button>}
              {!showBcc && <button type="button" className="btn ghost small cc-toggle" onClick={() => setShowBcc(true)}>Bcc</button>}
            </span>
          )} />
        {showCc && (
          <Recipients label="Cc" value={draft.cc ?? ""} onChange={(v) => set("cc", v)} placeholder="separe vários por vírgula"
            own={accounts.map((a) => a.username)} />
        )}
        {showBcc && (
          <Recipients label="Bcc" value={draft.bcc ?? ""} onChange={(v) => set("bcc", v)} placeholder="cópia oculta"
            own={accounts.map((a) => a.username)} />
        )}
        {error && <p key={errorKey} className="form-error composer-error" role="alert">{error}</p>}
        <label className="line">
          <span>Assunto</span>
          <input type="text" value={draft.subject} onChange={(e) => set("subject", e.target.value)} />
        </label>
      </div>

      <RichEditor ref={editor} initialHtml={base.html} onChange={onEditorChange} label="Mensagem" font={font} placeholder="Escreva a mensagem" />

      {(files.length > 0 || attachNote) && (
        <div className="attach-bar">
          {files.length > 0 && (
            <ul className="chips" aria-label="Anexos">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="chip">
                  <FileIcon size={14} weight="bold" aria-hidden />
                  <span className="chip-name" title={f.name}>{f.name}</span>
                  <span className="chip-size">{fmtSize(b64Size(f.data))}</span>
                  <button type="button" className="chip-x" aria-label={`Remover ${f.name}`} onClick={() => removeFile(i)}>
                    <X size={12} weight="bold" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {files.length > 0 && <span className="attach-total" title={inline ? "Inclui as imagens do texto" : undefined}>{fmtSize(total)} de 25 MB</span>}
          {attachNote && <p className="form-error" role="alert">{attachNote}</p>}
        </div>
      )}

      <footer className="composer-foot">
        <span className="hint-keys">Enviar: <kbd>{mac ? "⌘" : "Ctrl"}</kbd><kbd>↵</kbd></span>
        {files.length === 0 && <span className="attach-hint">Arraste arquivos para anexar</span>}
      </footer>

      {confirming && (
        <div className="confirm" role="alertdialog" aria-labelledby="discard-title">
          <p id="discard-title">Descartar rascunho?</p>
          <div className="confirm-actions">
            <button type="button" className="btn" onClick={() => setConfirming(false)} autoFocus>Continuar editando</button>
            <button type="button" className="btn danger" onClick={discard}>Descartar</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Botão "Modelos": lista as respostas prontas e insere a escolhida. */
function TemplateMenu({ templates, onPick }: { templates: Template[]; onPick: (t: Template) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useDismiss(open, () => setOpen(false), root);
  return (
    <span className="cat-picker" ref={root}>
      <button type="button" className="icon-btn" aria-label="Modelos de resposta" title="Modelos de resposta" aria-haspopup="menu" aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((o) => !o)}>
        <ChatTeardropText size={16} weight="bold" />
      </button>
      {open && (
        <div className="cat-menu when-menu" data-up role="menu" aria-label="Modelos de resposta">
          {templates.filter((t) => t.body.trim()).map((t) => (
            <button key={t.id} type="button" role="menuitem" onClick={() => { setOpen(false); onPick(t); }}>
              <span>{t.name || "(sem nome)"}</span>
            </button>
          ))}
          {!templates.some((t) => t.body.trim()) && <p className="cat-empty">Crie modelos em Configurações, Respostas prontas.</p>}
        </div>
      )}
    </span>
  );
}

/** Botão "Assinatura": troca a assinatura do corpo pelas da conta, tira ou abre as configurações. */
function SignatureMenu({ list, current, onPick, onManage }: { list: Signature[]; current: string | undefined; onPick: (s: Signature | undefined) => void; onManage: () => void }) {
  const [open, setOpen] = useState(false);
  const [kb, setKb] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const pick = (run: () => void) => { setOpen(false); run(); };
  return (
    <>
      <button ref={anchor} type="button" className="icon-btn" aria-label="Assinatura" title="Assinatura" aria-haspopup="menu" aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()} onClick={(e) => { setKb(e.detail === 0); setOpen((o) => !o); }}>
        <SignatureIcon size={16} weight="bold" />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} label="Assinatura" role="menu" focusFirst={kb} className="pop-list pop-sig">
        {list.map((s) => (
          <button key={s.id} type="button" className="pop-item" role="menuitemradio" aria-checked={s.id === current} onClick={() => pick(() => onPick(s))}>
            <span className="pop-item-text">{s.name || "(sem nome)"}</span>
            {s.id === current && <Check className="pop-check" size={14} weight="bold" aria-hidden />}
          </button>
        ))}
        {list.length === 0 && <p className="pop-empty">Nenhuma assinatura para esta conta.</p>}
        <button type="button" className="pop-item" role="menuitemradio" aria-checked={current === ""} onClick={() => pick(() => onPick(undefined))}>
          <span className="pop-item-text">Sem assinatura</span>
          {current === "" && <Check className="pop-check" size={14} weight="bold" aria-hidden />}
        </button>
        <span className="pop-sep" role="separator" />
        <button type="button" className="pop-item" role="menuitem" onClick={() => pick(onManage)}>
          <GearSix size={15} weight="bold" aria-hidden />
          <span className="pop-item-text">Gerenciar assinaturas…</span>
        </button>
      </Popover>
    </>
  );
}
