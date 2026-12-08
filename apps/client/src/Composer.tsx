// Escrever e responder. Painel fixo, sem cobrir a mensagem que está sendo respondida.
// Salva sozinho como rascunho (debounce de 1,5 s); Esc e X guardam o rascunho e fecham, a lixeira descarta
// (com confirmação se há texto). Ctrl/Cmd+Enter envia.
// O corpo é um editor formatado (contentEditable); `draft.html` é a fonte e `draft.body` o texto simples derivado.
import { useEffect, useRef, useState } from "react";
import { ArrowArcLeft, ArrowArcRight, ArrowsIn, ArrowsOut, ChatTeardropText, Clock, Eraser, Minus, File as FileIcon, LinkSimple, ListBullets, ListNumbers, Microphone, Paperclip, PaperPlaneTilt, Quotes, TextB, TextItalic, TextUnderline, Trash, X } from "@phosphor-icons/react";
import { aliasLines } from "./aliases";
import { api, isTauri, type Account, type Draft, type OutAttachment, type Settings } from "./api";
import { dictate, DICTATION_KEY, DICTATION_TIP, dictationPlatform, forcedPlatform, isDictationShortcut, tooSoon, trackBodySelection } from "./dictation";
import { fmtSize } from "./format";
import { Recipients } from "./Recipients";
import { escapeHtml, htmlToText, outgoingHtml, sanitizeHtml, textToHtml } from "./richtext";
import { toast } from "./toast";
import { type Template } from "./productivity";
import { useDismiss, WhenMenu } from "./WhenMenu";

export interface ComposeInit extends Draft {
  title: string;
  /** Voltou de um envio desfeito ou com falha: conta como alterado. */
  restored?: boolean;
  /** Rascunho salvo que este painel continua; ausente = o painel cria um id novo. */
  draftId?: string;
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
}

/** HTML inicial: o do rascunho/resposta, ou o texto simples (rascunhos antigos) convertido. */
const initialHtml = (i: Draft) => (i.html?.trim() ? sanitizeHtml(i.html) : textToHtml(i.body));

const EXIT_MS = 150;
const AUTOSAVE_MS = 1500;
const mac = /Mac|iPhone|iPad/.test(navigator.platform);

/** Limite do total anexado (o servidor recusa acima de 25 MB). */
const MAX_BYTES = 25 * 1024 * 1024;

/** Cada destinatário precisa ter algo@algo. */
function badAddress(list: string): string | undefined {
  return list.split(/[,;]/).map((s) => s.trim()).filter(Boolean).find((s) => !/[^\s<@]+@[^\s>@]+\.[^\s>@]+/.test(s));
}

function invalidRecipient(to: string): string | null {
  if (!to.split(/[,;]/).some((s) => s.trim())) return "Informe para quem vai a mensagem.";
  const bad = badAddress(to);
  return bad ? `Endereço inválido: ${bad}` : null;
}

/** Bytes do arquivo a partir do base64. */
const b64Size = (data: string) => Math.floor((data.length * 3) / 4) - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(",") + 1));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function Composer({ init, accounts, settings, onSend, onSchedule, templates, onDiscard }: Props) {
  const [base] = useState(() => { const html = initialHtml(init); return { html, body: htmlToText(html) }; });
  const [draft, setDraft] = useState<ComposeInit>(() => ({ ...init, ...base }));
  /** Arquivo do sistema passando por cima do compositor: realça e, ao soltar, anexa. */
  const [fileOver, setFileOver] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const linkRange = useRef<Range | null>(null);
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
  const bodyRef = useRef<HTMLDivElement>(null);
  // Ditado do sistema (Windows/Android): lembra onde o cursor estava no corpo e evita ativar duas vezes seguidas.
  const dictation = useRef({ platform: dictationPlatform(navigator.userAgent, isTauri, forcedPlatform()), range: null as Range | null, last: { at: 0 } }).current;
  useEffect(() => (bodyRef.current ? trackBodySelection(bodyRef.current, dictation) : undefined), [dictation]);
  function dictar() {
    const body = bodyRef.current;
    if (!body || !dictation.platform || tooSoon(dictation.last, Date.now())) return;
    dictate(body, dictation, dictation.platform, isTauri).then(
      (r) => { if (r === "simulated") toast("Ditado simulado (modo de exemplo)."); },
      (e: Error) => toast(e.message, "error"),
    );
  }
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
  const total = files.reduce((n, f) => n + b64Size(f.data), 0);

  // Resposta: cursor no topo do corpo, acima da citação. Nova: começa pelo destinatário.
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.innerHTML = base.html;
    if (el && init.reply_to !== null && init.to) {
      el.focus();
      const r = document.createRange();
      r.setStart(el, 0);
      r.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
      el.scrollTo(0, 0);
    } else {
      toRef.current?.focus();
    }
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
    return { ...draft, html: outgoingHtml(draft.html ?? ""), draftId };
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

  /** Insere a resposta pronta onde está o cursor (ou no fim do corpo). */
  function insertTemplate(t: Template) {
    const el = bodyRef.current;
    if (!el) return;
    el.focus();
    if (!el.contains(window.getSelection()?.anchorNode ?? null)) {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(r);
    }
    document.execCommand("insertHTML", false, textToHtml(t.body));
    onEditorInput();
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dictation.platform && isDictationShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
        dictar();
      } else if (e.key === "Escape") {
        // Lista de sugestões e barra de link tratam o próprio Esc.
        if (document.querySelector(".suggest-list, .link-bar")) return;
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

  function onEditorInput() {
    const html = bodyRef.current?.innerHTML ?? "";
    setDraft((d) => ({ ...d, html, body: htmlToText(html) }));
    setSaved(false);
  }

  function format(cmd: string, arg?: string) {
    bodyRef.current?.focus();
    document.execCommand(cmd, false, arg);
  }

  const inQuote = () => document.queryCommandValue("formatBlock").toLowerCase() === "blockquote";
  const toggleQuote = () => format("formatBlock", inQuote() ? "div" : "blockquote");
  const clearFormat = () => { format("removeFormat"); format("unlink"); format("formatBlock", "div"); };

  function openLink() {
    const sel = window.getSelection();
    linkRange.current = sel?.rangeCount && bodyRef.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    setLink("");
  }

  function applyLink() {
    let url = (link ?? "").trim();
    setLink(null);
    const el = bodyRef.current;
    if (!el || !url) return el?.focus();
    el.focus();
    if (linkRange.current) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(linkRange.current);
    }
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = url.includes("@") && !url.includes("/") ? `mailto:${url}` : `https://${url}`;
    if (!/^(https?:|mailto:|tel:)/i.test(url)) return void toast("Use um link http, https ou mailto.", "error");
    if (window.getSelection()?.isCollapsed ?? true) format("insertHTML", `<a href="${escapeHtml(url)}">${escapeHtml(url.replace(/^mailto:/i, ""))}</a>`);
    else format("createLink", url);
  }

  function onEditorKey(e: React.KeyboardEvent) {
    if (!(mac ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey) return;
    const cmd = { b: "bold", i: "italic", u: "underline" }[e.key.toLowerCase()];
    if (cmd) { e.preventDefault(); format(cmd); }
    else if (e.key.toLowerCase() === "k") { e.preventDefault(); openLink(); }
  }

  /** Cola sempre limpo: só a estrutura do HTML (sem estilos, scripts nem imagens) ou o texto simples. */
  function onPaste(e: React.ClipboardEvent) {
    e.preventDefault();
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");
    if (html) format("insertHTML", sanitizeHtml(html));
    else if (text) format("insertText", text);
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
    <section className="composer" role="dialog" aria-labelledby="composer-title" data-leaving={leaving || undefined} data-max={maxed || undefined} data-min={minimized || undefined} data-fileover={fileOver || undefined} {...fileDrop}>
      <header className="composer-head">
        <h2 id="composer-title" onDoubleClick={() => setMinimized((m) => !m)}>{draft.title}</h2>
        <div className="composer-win">
          <button type="button" className="icon-btn" aria-label={minimized ? "Restaurar" : "Minimizar"} title={minimized ? "Restaurar" : "Minimizar"}
            onClick={() => { setMinimized((m) => !m); setMaxed(false); }}>
            <Minus size={16} weight="bold" />
          </button>
          <button type="button" className="icon-btn" aria-label={maxed ? "Reduzir" : "Maximizar"} title={maxed ? "Reduzir" : "Maximizar"}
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
        <TemplateMenu templates={templates} onPick={insertTemplate} />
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
              onChange={(e) => {
                const [account, ...from] = e.target.value.split("|");
                set("account", account);
                set("from", from.join("|") || undefined);
              }}>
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

      <div className="fmt-bar" role="toolbar" aria-label="Formatação">
        {([
          ["Desfazer", `${mac ? "⌘" : "Ctrl+"}Z`, <ArrowArcLeft size={15} weight="bold" />, () => format("undo")],
          ["Refazer", `${mac ? "⌘⇧" : "Ctrl+"}${mac ? "Z" : "Y"}`, <ArrowArcRight size={15} weight="bold" />, () => format("redo")],
          ["Negrito", `${mac ? "⌘" : "Ctrl+"}B`, <TextB size={15} weight="bold" />, () => format("bold")],
          ["Itálico", `${mac ? "⌘" : "Ctrl+"}I`, <TextItalic size={15} weight="bold" />, () => format("italic")],
          ["Sublinhado", `${mac ? "⌘" : "Ctrl+"}U`, <TextUnderline size={15} weight="bold" />, () => format("underline")],
          ["Lista com marcadores", "", <ListBullets size={15} weight="bold" />, () => format("insertUnorderedList")],
          ["Lista numerada", "", <ListNumbers size={15} weight="bold" />, () => format("insertOrderedList")],
          ["Link", `${mac ? "⌘" : "Ctrl+"}K`, <LinkSimple size={15} weight="bold" />, openLink],
          ["Citação", "", <Quotes size={15} weight="bold" />, toggleQuote],
          ["Limpar formatação", "", <Eraser size={15} weight="bold" />, clearFormat],
          ...(dictation.platform ? [["Ditar", DICTATION_KEY, <Microphone size={15} weight="bold" />, dictar, DICTATION_TIP[dictation.platform]]] : []),
        ] as [string, string, React.ReactNode, () => void, string?][]).map(([name, key, icon, run, tip]) => (
          <button key={name} type="button" className="icon-btn" aria-label={name} title={tip ? `${tip} (${key})` : key ? `${name} (${key})` : name}
            onMouseDown={(e) => e.preventDefault()} onClick={run}>
            {icon}
          </button>
        ))}
      </div>
      {link !== null && (
        <form className="link-bar" onSubmit={(e) => { e.preventDefault(); applyLink(); }}>
          <input autoFocus type="text" value={link} placeholder="https://exemplo.com" aria-label="Endereço do link"
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { setLink(null); bodyRef.current?.focus(); } }} />
          <button type="submit" className="btn small">Aplicar</button>
        </form>
      )}
      <div ref={bodyRef} className="composer-body rich" contentEditable suppressContentEditableWarning spellCheck
        role="textbox" aria-multiline="true" aria-label="Mensagem"
        onInput={onEditorInput} onPaste={onPaste} onKeyDown={onEditorKey} />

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
          {files.length > 0 && <span className="attach-total">{fmtSize(total)} de 25 MB</span>}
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
