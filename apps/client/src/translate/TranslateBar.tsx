// Faixa "Traduzir" no topo da mensagem: só aparece quando a mensagem não está em português.
import { Translate } from "@phosphor-icons/react";
import { LANG_NAME } from "./detect";
import { fmtMB } from "./route";
import type { Translation } from "./useTranslation";
import "./translate.css";

export function TranslateBar({ t }: { t: Translation }) {
  const { lang, phase } = t;
  if (!lang || lang === "pt") return null;
  const name = LANG_NAME[lang] ?? lang;
  const icon = <Translate size={15} weight="bold" aria-hidden />;

  if (!t.available) {
    return <div className="translate-bar" role="status" data-muted>{icon}<span>Mensagem em {name}. Ainda não há pacote de tradução de {name} para português.</span></div>;
  }
  switch (phase.kind) {
    case "confirm":
      return (
        <div className="translate-bar" role="alertdialog" aria-label="Baixar pacote de idioma">
          {icon}
          <span>Baixar pacote {name} → português, {fmtMB(phase.bytes)}? Baixa uma vez só; a tradução roda neste aparelho e o texto do e-mail não sai dele.</span>
          <span className="translate-actions">
            <button type="button" className="btn" onClick={() => void t.accept(phase.ids)} autoFocus>Baixar</button>
            <button type="button" className="btn ghost" onClick={t.cancel}>Agora não</button>
          </span>
        </div>
      );
    case "downloading": {
      const pct = phase.total ? Math.floor((phase.done / phase.total) * 100) : 0;
      return (
        <div className="translate-bar" role="status">
          {icon}
          <span>Baixando pacote {name} → português… {fmtMB(phase.done)} de {fmtMB(phase.total)}</span>
          <progress className="translate-progress" max={100} value={pct} aria-label={`Download do pacote: ${pct}%`} />
          <span className="translate-actions"><button type="button" className="btn ghost" onClick={t.cancel}>Cancelar</button></span>
        </div>
      );
    }
    case "translating": {
      const pct = Math.floor(phase.frac * 100);
      return (
        <div className="translate-bar" role="status">
          {icon}
          <span>Traduzindo de {name}…{pct > 0 ? ` ${pct}%` : ""}</span>
          <progress className="translate-progress" max={100} value={pct} aria-label={`Tradução: ${pct}%`} />
          <span className="translate-actions"><button type="button" className="btn ghost" onClick={t.cancel}>Cancelar</button></span>
        </div>
      );
    }
    case "done":
      return (
        <div className="translate-bar" role="status" data-done>
          {icon}<span>Traduzido de {name} · tradução automática feita neste aparelho</span>
          <span className="translate-actions"><button type="button" className="btn ghost" onClick={t.original}>Ver original</button></span>
        </div>
      );
    case "error":
      return (
        <div className="translate-bar" role="alert" data-error>
          {icon}<span>Não foi possível traduzir: {phase.msg}</span>
          <span className="translate-actions"><button type="button" className="btn" onClick={t.translate}>Tentar de novo</button></span>
        </div>
      );
    default:
      return (
        <div className="translate-bar" role="status">
          {icon}<span>Mensagem em {name}.</span>
          <span className="translate-actions"><button type="button" className="btn" onClick={t.translate}>Traduzir para português</button></span>
        </div>
      );
  }
}
