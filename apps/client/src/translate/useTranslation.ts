// Estado da tradução de uma mensagem aberta no leitor. A tradução fica só na memória da tela: a mensagem guardada,
// a resposta e o encaminhamento continuam com o original.
import { useCallback, useEffect, useRef, useState } from "react";
import { detectLang } from "./detect";
import { route } from "./route";
import { sampleText } from "./segment";
import type { Result, Source } from "./lib";

/** Motor, pacotes e WASM só são carregados no primeiro "Traduzir": a abertura do app e do leitor não paga por eles. */
const lib = () => import("./lib");

export type Phase =
  | { kind: "idle" }
  | { kind: "confirm"; ids: string[]; bytes: number }
  | { kind: "downloading"; done: number; total: number }
  | { kind: "translating"; frac: number }
  | { kind: "done" }
  | { kind: "error"; msg: string };

/** Traduções prontas desta sessão: voltar para a mensagem ou alternar "Ver original" não traduz de novo. */
const CACHE_MAX = 20;
const cache = new Map<string, Result>();
const remember = (key: string, r: Result) => {
  cache.set(key, r);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
};

/** Tudo o que o motor precisa existe neste WebView? Se não, a faixa "Traduzir" não aparece. */
export const supported = () =>
  typeof WebAssembly === "object" && typeof Worker === "function" && typeof DecompressionStream === "function" &&
  typeof indexedDB === "object" && !!globalThis.crypto?.subtle;

/** Idioma da mensagem, decidido depois de pintar (o parse do HTML não atrasa a abertura). */
function useLang(m: Source) {
  // Guarda de qual mensagem é o idioma: ao trocar, a anterior não empresta o dela nem por um quadro.
  const [st, setSt] = useState({ id: m.id, lang: "" });
  useEffect(() => {
    setSt({ id: m.id, lang: "" });
    if (!supported()) return;
    const t = setTimeout(() => {
      const text = m.body_html ? sampleText(new DOMParser().parseFromString(m.body_html, "text/html").body) : m.body_text.slice(0, 3000);
      setSt({ id: m.id, lang: detectLang(text) });
    }, 0);
    return () => clearTimeout(t);
  }, [m.id, m.body_html, m.body_text]);
  return st.id === m.id ? st.lang : "";
}

export function useTranslation(m: Source) {
  const lang = useLang(m);
  const models = lang && lang !== "pt" ? route(lang) : [];
  const key = `${m.id}:${lang}`;
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [shown, setShown] = useState<Result | null>(null);
  const job = useRef<AbortController | null>(null);

  // Trocou de mensagem: cancela o que estava em andamento e volta ao original. Nada da anterior chega a esta.
  useEffect(() => {
    setPhase({ kind: "idle" });
    setShown(null);
    return () => { job.current?.abort(); job.current = null; };
  }, [key]);

  const translateNow = useCallback(async (skipCheck = false) => {
    const hit = cache.get(key);
    if (hit) { setShown(hit); setPhase({ kind: "done" }); return; }
    job.current?.abort();
    const ctl = new AbortController();
    job.current = ctl;
    const live = () => job.current === ctl && !ctl.signal.aborted;
    try {
      const { missing, modelSize, run } = await lib();
      if (!skipCheck) {
        const need = await missing(lang);
        if (need.length) {
          if (live()) setPhase({ kind: "confirm", ids: need, bytes: need.reduce((s, id) => s + modelSize(id), 0) });
          return;
        }
      }
      // Trocou de mensagem durante o import/consulta: não deixa a nova presa em "Traduzindo…".
      if (!live()) return;
      setPhase({ kind: "translating", frac: 0 });
      const r = await run(m, models, ctl.signal, (frac) => live() && setPhase({ kind: "translating", frac }));
      remember(key, r);
      if (!live()) return;
      setShown(r);
      setPhase({ kind: "done" });
    } catch (e) {
      if (!live() || (e as Error).name === "Cancelled") return;
      setPhase({ kind: "error", msg: String((e as Error).message ?? e) });
    }
  }, [key, lang, m, models.join()]);

  /** "Baixar": só aqui o app usa a rede, e só para o pacote de idioma. Ao terminar, traduz. */
  const accept = useCallback(async (ids: string[]) => {
    job.current?.abort();
    const ctl = new AbortController();
    job.current = ctl;
    try {
      const { download } = await lib();
      await download(ids, (done, total) => job.current === ctl && setPhase({ kind: "downloading", done, total }), ctl.signal);
      if (job.current === ctl) await translateNow(true);
    } catch (e) {
      if (job.current !== ctl) return;
      if (ctl.signal.aborted) { setPhase({ kind: "idle" }); return; }
      const msg = String((e as Error).message ?? e);
      setPhase({ kind: "error", msg: /fetch|network|Failed/i.test(msg) ? "Sem conexão para baixar o pacote. Tente de novo com a rede ligada." : msg });
    }
  }, [translateNow]);

  const cancel = useCallback(() => {
    job.current?.abort();
    job.current = null;
    setPhase({ kind: "idle" });
  }, []);

  return {
    lang,
    /** Há modelo para esse idioma → português. */
    available: models.length > 0,
    phase,
    translated: phase.kind === "done" ? shown : null,
    translate: () => void translateNow(),
    accept,
    cancel,
    original: () => setPhase({ kind: "idle" }),
  };
}

export type Translation = ReturnType<typeof useTranslation>;
