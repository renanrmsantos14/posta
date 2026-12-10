// Configurações › Tradução: pacotes de idioma baixados, com tamanho e botão de remover.
import { useEffect, useState } from "react";
import { Trash } from "@phosphor-icons/react";
import { LANG_NAME } from "./detect";
import { fmtMB, MODELS } from "./route";
import { supported } from "./useTranslation";
import { toast } from "../toast";
import "./translate.css";

const label = (id: string) => {
  const [from, to] = id.split("-");
  return `${LANG_NAME[from] ?? from} → ${LANG_NAME[to] ?? to}`;
};
const usedFor = (id: string) => (id === "en-pt" ? "Usado por todos os idiomas" : "Passa pelo inglês: precisa também de inglês → português");
const SOURCES = Object.keys(MODELS).map((id) => id.split("-")[0]).filter((l) => l !== "en");

export function TranslateSettings() {
  const [list, setList] = useState<{ id: string; size: number }[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!supported()) return;
    let live = true;
    let off = () => {};
    // O código dos pacotes (IndexedDB) só carrega quando esta seção abre.
    void import("./packs").then((p) => {
      if (!live) return; // seção fechada antes do import: não assina (o `off` da limpeza já rodou)
      const load = () => p.installed().then((l) => live && setList(l.sort((a, b) => a.id.localeCompare(b.id))), () => live && setList([]));
      off = p.onPacksChanged(load);
      void load();
    });
    return () => { live = false; off(); };
  }, []);

  const remove = async (id: string) => {
    setBusy(id);
    try { await (await import("./packs")).removePack(id); }
    catch (e) { toast(`Não consegui remover o pacote: ${(e as Error)?.message ?? e}`, "error"); }
    finally { setBusy(null); }
  };

  if (!supported()) {
    return <section className="settings-group" aria-label="Tradução"><p className="settings-sub">Este aparelho não tem o que o tradutor offline precisa (WebAssembly e Web Workers). O botão Traduzir fica escondido.</p></section>;
  }
  return (
    <section className="settings-group" aria-label="Tradução">
      <p className="settings-sub">
        Mensagens em outro idioma ganham o botão <b>Traduzir</b> no leitor. A tradução roda neste aparelho (modelos do Firefox Translations); o texto dos e-mails nunca sai dele.
        A rede só é usada para baixar um pacote de idioma, uma vez, depois que você confirma.
      </p>
      <div className="settings-strong">Pacotes instalados</div>
      {list === null ? null : list.length === 0 ? (
        <p className="settings-sub">Nenhum pacote baixado ainda.</p>
      ) : (
        <ul className="translate-packs" aria-label="Pacotes de idioma instalados">
          {list.map((p) => (
            <li key={p.id}>
              <span>
                <span className="settings-strong">{label(p.id)}</span>
                <span className="settings-sub"> · {usedFor(p.id)}</span>
              </span>
              <span className="translate-actions">
                <span className="pack-size">{fmtMB(p.size)}</span>
                <button type="button" className="btn ghost" disabled={busy === p.id} onClick={() => void remove(p.id)} aria-label={`Remover pacote ${label(p.id)}`}>
                  <Trash size={14} weight="bold" aria-hidden /> Remover
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="settings-sub">Disponíveis para português: inglês{SOURCES.map((l) => `, ${LANG_NAME[l] ?? l}`).join("")}. O pacote é oferecido na primeira vez que você traduz uma mensagem nesse idioma.</p>
    </section>
  );
}
