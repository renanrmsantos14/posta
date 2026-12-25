// Esperas com a forma do conteúdo: linhas-fantasma na lista e no "Hoje", e o corpo do e-mail que ainda está chegando.
// Tudo aparece só depois de ~150 ms (styles.css, "Esperas"): carga rápida não pisca.
import type { CSSProperties } from "react";
import { ROW_H, type Density } from "./MessageList";

/** Largura da barra, em % do espaço dela; vai em `--w` para a densidade poder trocar pelo CSS. */
const w = (pct: number) => ({ "--w": `${pct}%` }) as CSSProperties;
/** Larguras variadas: linhas todas iguais leem como grade, não como texto. */
const WIDTHS = [62, 48, 71, 55, 66, 44, 58, 69];
const width = (i: number) => WIDTHS[i % WIDTHS.length];

/** Uma linha da lista: remetente e data em cima, assunto embaixo (e a prévia, onde a linha real tem três linhas). */
function GhostRow({ i, height }: { i: number; height?: number }) {
  return (
    <div className="skel-row" style={{ height }}>
      <span className="skel skel-from" style={w(width(i) * 0.6)} />
      <span className="skel skel-date" />
      <span className="skel skel-sub" style={w(width(i + 3))} />
      <span className="skel skel-snip" style={w(width(i + 5) + 20)} />
    </div>
  );
}

/** Lista: um cabeçalho de data e linhas-fantasma na altura da linha de verdade, na densidade em uso. */
export function ListSkeleton({ density }: { density: Density }) {
  return (
    <div className="skel-list" role="status">
      <span className="sr">Carregando mensagens…</span>
      <span className="skel skel-group" />
      {Array.from({ length: 14 }, (_, i) => <GhostRow key={i} i={i} height={ROW_H[density]} />)}
    </div>
  );
}

/** Hoje: a linha de resumo e dois grupos-fantasma. */
export function TodaySkeleton() {
  return (
    <div className="skel-list skel-today" role="status">
      <span className="sr">Montando o resumo…</span>
      <span className="skel skel-meta" />
      {[2, 4].map((n, g) => (
        <section key={g}>
          <span className="skel skel-group" style={w(24 + g * 8)} />
          {Array.from({ length: n }, (_, i) => <GhostRow key={i} i={g * 2 + i} />)}
        </section>
      ))}
    </div>
  );
}

/** Corpo do e-mail em espera: fio de progresso sob o cabeçalho e parágrafos-fantasma. */
export function ReaderSkeleton() {
  return (
    <div className="skel-reader" role="status">
      <span className="sr">Abrindo a mensagem…</span>
      <div className="wire" />
      <div className="skel-body">
        {[94, 88, 97, 72, 0, 91, 84, 46].map((p, i) => <span key={i} className={p ? "skel" : "skel-gap"} style={p ? w(p) : undefined} />)}
      </div>
    </div>
  );
}
