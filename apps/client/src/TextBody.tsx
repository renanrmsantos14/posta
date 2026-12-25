// Corpo de texto puro: links clicáveis, citação recolhida, colunas monoespaçadas e assinatura discreta.
// O texto do e-mail vira só nós do React; link é `http`, `https` ou `mailto` e abre por `openLink`.
import { memo, useMemo, useState } from "react";
import { CaretDown } from "@phosphor-icons/react";
import { hrefOf, linkParts } from "./bubbleText";
import { openLink } from "./HtmlBody";
import { parseText, type TextBlock } from "./plainText";

function Link({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} onClick={(e) => { e.preventDefault(); openLink(href); }} onAuxClick={(e) => e.preventDefault()}>{label}</a>
  );
}

/** `plain`: passou do teto de links do e-mail (`parseText`). */
const linked = ({ text, plain }: { text: string; plain?: true }) =>
  plain ? text : linkParts(text).map((p, i) =>
    typeof p === "string" ? p
    : "url" in p ? <Link key={i} href={hrefOf(p.url)} label={p.url} />
    : <Link key={i} href={`mailto:${p.email}`} label={p.email} />,
  );

/** `memo`: abrir ou fechar a citação não relê o texto (os blocos são os mesmos objetos). */
const Block = memo(function Block({ b }: { b: TextBlock }) {
  if (b.kind === "quote") return <blockquote className="text-quote">{b.blocks.map((x, i) => <Block key={i} b={x} />)}</blockquote>;
  if (b.kind === "cols") return <pre className="text-cols" tabIndex={0}>{linked(b)}</pre>;
  return <p className={b.kind === "sig" ? "text-sig" : undefined}>{linked(b)}</p>;
});

/** Citação atrás de "Mostrar citação". Fica no DOM escondida: a impressão sai com ela. */
function Folded({ blocks, tail }: { blocks: TextBlock[]; tail?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-fold">
      <button type="button" className="btn ghost small text-fold-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <CaretDown size={13} weight="bold" aria-hidden /> {open ? "Esconder citação" : "Mostrar citação"}
      </button>
      <div className={tail ? "text-fold-body text-tail" : "text-fold-body"} hidden={!open}>{blocks.map((b, i) => <Block key={i} b={b} />)}</div>
    </div>
  );
}

export const TextBody = memo(function TextBody({ text, fresh }: { text: string; fresh?: string | null }) {
  const { blocks, tail } = useMemo(() => parseText(text, fresh), [text, fresh]);
  // Mensagem que é só citação: recolher deixaria a tela em branco.
  const fold = blocks.some((b) => b.kind !== "quote" && b.kind !== "sig");
  return (
    <div className="body text-body">
      {blocks.map((b, i) => (b.kind === "quote" && fold ? <Folded key={i} blocks={[b]} /> : <Block key={i} b={b} />))}
      {tail.length > 0 && <Folded tail blocks={tail} />}
    </div>
  );
});
