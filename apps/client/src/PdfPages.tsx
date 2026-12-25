// PDF dentro do app com PDF.js (build "legacy", que roda nos WebViews antigos do Android). É carregado
// sob demanda por React.lazy em AttachmentPreview: quem nunca abre um PDF não baixa o PDF.js.
// Sem visualizador nativo do WebView (não existe no Android e varia no webkit2gtk).
import { useEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

interface Props {
  data: Uint8Array;
  onError: (message: string) => void;
}

export default function PdfPages({ data, onError }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [width, setWidth] = useState(0);
  const fail = useRef(onError);
  fail.current = onError;

  useEffect(() => {
    // O PDF.js toma posse do buffer; passa uma cópia para o conteúdo continuar utilizável (Salvar).
    const task = pdfjs.getDocument({ data: data.slice() });
    let gone = false;
    task.promise.then(
      (d) => (gone ? void task.destroy() : setDoc(d)),
      (e: unknown) => {
        if (gone) return;
        fail.current((e as { name?: string })?.name === "PasswordException" ? "Este PDF tem senha e não abre aqui." : "O PDF está corrompido ou não pôde ser lido.");
      },
    );
    return () => {
      gone = true;
      void task.destroy();
      setDoc(null);
    };
  }, [data]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.floor(el.clientWidth)));
    ro.observe(el);
    setWidth(Math.floor(el.clientWidth));
    return () => ro.disconnect();
  }, []);

  return (
    <div className="pv-pdf" ref={box} aria-label="Páginas do PDF">
      {doc && width > 0 && Array.from({ length: doc.numPages }, (_, i) => <Page key={i} doc={doc} n={i + 1} width={width} />)}
    </div>
  );
}

/** Uma página: só desenha quando chega perto da tela, e reserva a altura antes para a rolagem não pular. */
function Page({ doc, n, width }: { doc: PDFDocumentProxy; n: number; width: number }) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [ratio, setRatio] = useState(1.414);

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;
    let gone = false;
    void doc.getPage(n).then((page) => {
      const el = canvas.current;
      if (gone || !el) return;
      const base = page.getViewport({ scale: 1 });
      setRatio(base.height / base.width);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: (width / base.width) * dpr });
      el.width = Math.floor(viewport.width);
      el.height = Math.floor(viewport.height);
      task = page.render({ canvas: el, viewport });
      task.promise.catch(() => {});
    }).catch(() => {});
    return () => {
      gone = true;
      task?.cancel();
    };
  }, [near, doc, n, width]);

  return (
    <div className="pv-page" ref={holder} style={{ height: Math.round(width * ratio) }} aria-label={`Página ${n} de ${doc.numPages}`}>
      <canvas ref={canvas} style={{ width, height: Math.round(width * ratio) }} />
    </div>
  );
}
