// Worker do tradutor, servido em /bergamot/ ao lado dos arquivos de @browsermt/bergamot-translator (plugin do vite.config.ts).
// Alguns WebViews servem o .wasm do app sem o tipo application/wasm, e o `instantiateStreaming` do pacote recusa.
// Aqui o .wasm é relido com o tipo certo antes de chegar ao pacote. Nada sai do aparelho: só lê arquivos do próprio app.
const appFetch = self.fetch.bind(self);
self.fetch = async (url, options) => {
  const res = await appFetch(url, options);
  if (!String(url).endsWith(".wasm")) return res;
  if (!res.ok) throw new Error(`Motor de tradução não encontrado (${res.status})`);
  return new Response(await res.arrayBuffer(), { headers: { "Content-Type": "application/wasm" } });
};
importScripts("translator-worker.js");
