// Configurações, Assinaturas: lista à esquerda, edição à direita (visual ou em HTML) e os padrões de cada conta.
// A lista vive aqui enquanto a tela está aberta e é gravada com um pequeno atraso (uma assinatura com imagem é grande
// para gravar a cada tecla); ao sair da tela o que falta é gravado na hora.
import { useEffect, useRef, useState } from "react";
import { Code, Copy, Plus, Signature as SignatureIcon, TextAa, Trash } from "@phosphor-icons/react";
import type { Account, Settings } from "./api";
import { fmtSize } from "./format";
import { sanitizeHtml } from "./richtext";
import { parseComposeFont } from "./editor/fonts";
import { Popover } from "./editor/Popover";
import { RichEditor } from "./editor/RichEditor";
import { legacyAccount, legacyKey, parseSignatures, serializeSignatures, sigDefaults, sigDefaultsKey, signaturesFor, SIGNATURES_KEY, type SigKind, type Signature } from "./signatures";

interface Props {
  accounts: Account[];
  settings: Settings;
  onSetting: (key: string, value: string) => void;
}

const SAVE_MS = 400;
const MAX_SIGNATURES = 30;
/** Acima disto a assinatura pesa em toda mensagem: a tela avisa. */
const HEAVY = 300 * 1024;
const KINDS: [SigKind, string][] = [["fresh", "Mensagens novas"], ["reply", "Respostas e encaminhamentos"]];

export function SignaturesSection({ accounts, settings, onSetting }: Props) {
  const [list, setList] = useState(() => parseSignatures(settings));
  const [selected, setSelected] = useState(() => list[0]?.id ?? "");
  const [mode, setMode] = useState<"visual" | "html">("visual");
  /** Código em edição no modo HTML: o que foi digitado, antes da limpeza. */
  const [code, setCode] = useState("");
  /** Muda a cada volta do modo HTML: o editor visual é montado de novo com o HTML limpo. */
  const [epoch, setEpoch] = useState(0);
  const [asking, setAsking] = useState(false);
  const trash = useRef<HTMLButtonElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const font = parseComposeFont(settings.composeFont);

  const pending = useRef<Signature[] | null>(null);
  const timer = useRef(0);
  const write = useRef(onSetting);
  write.current = onSetting;
  const flush = () => {
    window.clearTimeout(timer.current);
    if (pending.current) write.current(SIGNATURES_KEY, serializeSignatures(pending.current));
    pending.current = null;
  };
  useEffect(() => flush, []);

  function save(next: Signature[], now = false) {
    setList(next);
    pending.current = next;
    window.clearTimeout(timer.current);
    if (now) flush();
    else timer.current = window.setTimeout(flush, SAVE_MS);
  }

  const current = list.find((s) => s.id === selected) ?? list[0];
  const patch = (change: Partial<Signature>) => current && save(list.map((s) => (s.id === current.id ? { ...s, ...change } : s)));

  function select(id: string) {
    setSelected(id);
    setMode("visual");
    setAsking(false);
  }

  function add(from?: Signature) {
    const sig: Signature = from
      ? { ...from, id: crypto.randomUUID(), name: `${from.name || "Assinatura"} (cópia)`.slice(0, 60) }
      : { id: crypto.randomUUID(), name: list.length ? `Assinatura ${list.length + 1}` : "Assinatura", html: "", account: accounts.length === 1 ? accounts[0].id : current?.account ?? "" };
    save([...list, sig], true);
    select(sig.id);
    if (!from) requestAnimationFrame(() => nameRef.current?.select());
  }

  function remove() {
    if (!current) return;
    const i = list.indexOf(current);
    const next = list.filter((s) => s.id !== current.id);
    save(next, true);
    // A antiga, de texto simples, sai junto: senão voltaria a aparecer na lista.
    const old = legacyAccount(current.id);
    if (old !== null && settings[legacyKey(old)]) onSetting(legacyKey(old), "");
    select(next[Math.min(i, next.length - 1)]?.id ?? "");
  }

  function switchMode(next: "visual" | "html") {
    if (next === mode || !current) return;
    if (next === "html") setCode(current.html);
    else setEpoch((n) => n + 1);
    setMode(next);
  }

  const accountName = (id: string) => (id ? accounts.find((a) => a.id === id)?.username ?? "Conta removida" : "Todas as contas");
  const isDefault = (s: Signature) => accounts.some((a) => { const d = sigDefaults(settings, a.id, list); return d.fresh === s.id || d.reply === s.id; });

  function setDefault(account: string, kind: SigKind, id: string) {
    flush();
    onSetting(sigDefaultsKey(account), JSON.stringify({ ...sigDefaults(settings, account, list), [kind]: id }));
  }

  if (!current) {
    return (
      <section className="settings-group signatures" aria-label="Assinaturas">
        <div className="sig-empty">
          <span className="sig-empty-icon" aria-hidden><SignatureIcon size={22} weight="bold" /></span>
          <p className="settings-strong">Nenhuma assinatura ainda</p>
          <p className="settings-sub">Crie uma com texto formatado, imagem, link e tabela. Dá para ter várias por conta e escolher qual usar ao escrever.</p>
          <button type="button" className="btn primary" onClick={() => add()}><Plus size={15} weight="bold" /> Criar assinatura</button>
        </div>
      </section>
    );
  }

  return (
    <section className="settings-group signatures" aria-label="Assinaturas">
      <p className="settings-sub sig-intro">Entram no fim do que você escreve. No Composer, o botão “Assinatura” troca por outra ou tira.</p>
      <div className="sig-layout">
        <div className="sig-list">
          <ul aria-label="Assinaturas">
            {list.map((s) => (
              <li key={s.id}>
                <button type="button" className="sig-item" aria-current={s.id === current.id ? "true" : undefined} onClick={() => select(s.id)}>
                  <span className="sig-item-name">{s.name || "(sem nome)"}</span>
                  <span className="sig-item-sub">{accountName(s.account)}</span>
                  {isDefault(s) && <span className="sig-badge">Padrão</span>}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn small sig-add" disabled={list.length >= MAX_SIGNATURES} onClick={() => add()}>
            <Plus size={14} weight="bold" /> Nova assinatura
          </button>
        </div>

        <div className="sig-detail" key={current.id}>
          <div className="sig-head">
            <input ref={nameRef} className="sig-name" type="text" aria-label="Nome da assinatura" placeholder="Nome" maxLength={60} value={current.name}
              onChange={(e) => patch({ name: e.target.value })} />
            {(accounts.length > 1 || (current.account !== "" && !accounts.some((a) => a.id === current.account))) && (
              <select className="sig-account" aria-label="Conta da assinatura" value={current.account} onChange={(e) => patch({ account: e.target.value })}>
                <option value="">Todas as contas</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.username}</option>)}
                {current.account !== "" && !accounts.some((a) => a.id === current.account) && <option value={current.account}>Conta removida</option>}
              </select>
            )}
            <button type="button" className="icon-btn" aria-label="Duplicar assinatura" title="Duplicar" disabled={list.length >= MAX_SIGNATURES} onClick={() => add(current)}>
              <Copy size={15} weight="bold" />
            </button>
            <button ref={trash} type="button" className="icon-btn" aria-label="Excluir assinatura" title="Excluir" aria-haspopup="dialog" aria-expanded={asking}
              onClick={() => setAsking((a) => !a)}>
              <Trash size={15} weight="bold" />
            </button>
            <Popover open={asking} onClose={() => setAsking(false)} anchor={trash} label="Excluir assinatura" focusFirst className="pop-form pop-confirm">
              <p>Excluir “{current.name || "sem nome"}”? As mensagens já escritas não mudam.</p>
              <div className="pop-actions">
                <button type="button" className="btn small" onClick={() => setAsking(false)}>Cancelar</button>
                <button type="button" className="btn small danger" onClick={remove}>Excluir</button>
              </div>
            </Popover>
          </div>

          <div className="sig-editor" data-mode={mode}>
            {mode === "visual" ? (
              <RichEditor key={epoch} initialHtml={sanitizeHtml(current.html)} onChange={(html) => patch({ html })} label={`Assinatura ${current.name}`}
                font={font} placeholder="Escreva a assinatura: nome, cargo, telefone, logotipo…" imageMax={640} dropImages />
            ) : (
              <textarea className="sig-code" aria-label="HTML da assinatura" spellCheck={false} value={code} placeholder="<div>Seu nome</div>"
                onChange={(e) => { setCode(e.target.value); patch({ html: sanitizeHtml(e.target.value) }); }} />
            )}
          </div>

          <div className="sig-foot">
            <div className="seg" role="radiogroup" aria-label="Modo de edição">
              <button type="button" role="radio" aria-checked={mode === "visual"} onClick={() => switchMode("visual")}><TextAa size={14} weight="bold" /> Visual</button>
              <button type="button" role="radio" aria-checked={mode === "html"} onClick={() => switchMode("html")}><Code size={14} weight="bold" /> HTML</button>
            </div>
            <span className="sig-note" data-warn={current.html.length > HEAVY || undefined}>
              {mode === "html" ? "Scripts, estilos externos e imagens da internet são removidos."
                : current.html.length > HEAVY ? `Assinatura pesada (${fmtSize(current.html.length)}): vai em toda mensagem. Reduza a imagem.`
                : "Cole ou arraste uma imagem para embutir o logotipo."}
            </span>
          </div>
        </div>
      </div>

      {accounts.length > 0 && (
        <div className="sig-defaults">
          <h3 className="settings-strong">Assinatura padrão</h3>
          {accounts.map((a) => {
            const mine = signaturesFor(list, a.id);
            const def = sigDefaults(settings, a.id, list);
            return (
              <div key={a.id} className="sig-default-row">
                <div className="sig-default-account" title={a.username}>{a.username}</div>
                {KINDS.map(([kind, label]) => (
                  <label key={kind} className="field">{label}
                    <select value={def[kind]} onChange={(e) => setDefault(a.id, kind, e.target.value)}>
                      <option value="">Nenhuma</option>
                      {mine.map((s) => <option key={s.id} value={s.id}>{s.name || "(sem nome)"}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
