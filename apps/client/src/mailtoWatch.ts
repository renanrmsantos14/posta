// Link `mailto:` clicado fora do app: o backend o guarda (`take_pending_mailto`) e emite "open-mailto".
import { api, isTauri } from "./api";

/** Entrega a `run` o link pendente agora (app aberto pelo clique) e a cada novo clique; devolve como desligar. */
export function watchMailto(run: (url: string) => void): () => void {
  if (!isTauri) return () => {};
  let alive = true;
  let off: (() => void) | undefined;
  const drain = () => void api.takePendingMailto().then((url) => alive && url && run(url)).catch(() => {});
  import("@tauri-apps/api/event")
    .then(({ listen }) => listen("open-mailto", drain))
    .then((un) => {
      if (!alive) return un();
      off = un;
      // Só depois de escutar: um clique entre a busca e o registro ficaria parado no backend.
      drain();
    });
  return () => {
    alive = false;
    off?.();
  };
}
