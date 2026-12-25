// Plugin do Vite para o tradutor offline (src/translate). Em JS porque usa node:fs e o projeto não tem @types/node.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Tradutor offline (src/translate): o worker e o WASM do bergamot-translator ficam em /bergamot/, fora do pacote JS.
 * Só são baixados pelo WebView no primeiro "Traduzir"; a abertura do app não muda.
 */
const BERGAMOT = fileURLToPath(new URL("./node_modules/@browsermt/bergamot-translator/worker/", import.meta.url));
const BERGAMOT_FILES = {
  "posta-worker.js": fileURLToPath(new URL("./src/translate/posta-worker.js", import.meta.url)),
  "translator-worker.js": BERGAMOT + "translator-worker.js",
  "bergamot-translator-worker.js": BERGAMOT + "bergamot-translator-worker.js",
  "bergamot-translator-worker.wasm": BERGAMOT + "bergamot-translator-worker.wasm",
};
/** @returns {import("vite").Plugin} */
export function bergamot() {
  return {
    name: "bergamot-files",
    configureServer(server) {
      server.middlewares.use("/bergamot/", (req, res, next) => {
        const name = (req.url ?? "").split("?")[0].replace(/^\//, "");
        const file = BERGAMOT_FILES[name];
        if (!file) return next();
        res.setHeader("Content-Type", name.endsWith(".wasm") ? "application/wasm" : "text/javascript");
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const [name, file] of Object.entries(BERGAMOT_FILES)) this.emitFile({ type: "asset", fileName: `bergamot/${name}`, source: readFileSync(file) });
    },
  };
}

