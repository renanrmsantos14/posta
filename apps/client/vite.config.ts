import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { bergamot } from "./vite-bergamot.mjs";

/**
 * O Phosphor embute os 6 pesos de cada ícone; o app só usa regular, bold, fill e duotone.
 * Tira "thin" e "light" das definições no build (cerca de um terço do código de cada ícone).
 * Se o formato do pacote mudar, o ícone segue inteiro e o build avisa.
 */
const UNUSED_WEIGHTS = /\[\s*"(?:thin|light)",[\s\S]*?\n  \],?/g;
function phosphorWeights(): Plugin {
  return {
    name: "phosphor-weights",
    apply: "build",
    transform(code, id) {
      if (!/@phosphor-icons[\\/]react[\\/]dist[\\/]defs[\\/]/.test(id)) {
        if (!id.includes("node_modules") && /\bweight\b.*["'](?:thin|light)["']/.test(code)) this.error(`${id} usa um peso que este plugin remove`);
        return null;
      }
      if (code.match(UNUSED_WEIGHTS)?.length !== 2) {
        this.warn(`formato inesperado em ${id}: pesos mantidos`);
        return null;
      }
      return { code: code.replace(UNUSED_WEIGHTS, ""), map: null };
    },
  };
}

/**
 * As fontes da primeira tela só eram pedidas depois do primeiro cálculo de estilo: a tela nascia com a fonte
 * do sistema e era refeita quando as do app chegavam. Com `preload` elas já estão prontas no primeiro desenho.
 */
const FIRST_FONTS = /(?:geist|geist-mono|newsreader)-latin-wght-normal-[\w-]+\.woff2$/;
function preloadFonts(): Plugin {
  return {
    name: "preload-fonts",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler: (_html, ctx) =>
        Object.keys(ctx.bundle ?? {})
          .filter((f) => FIRST_FONTS.test(f))
          .map((f) => ({ tag: "link", attrs: { rel: "preload", as: "font", type: "font/woff2", href: `/${f}`, crossorigin: "" }, injectTo: "head-prepend" as const })),
    },
  };
}

// Tauri espera uma porta fixa; `strictPort` falha em vez de trocar de porta em silêncio.
export default defineConfig({
  plugins: [react(), phosphorWeights(), preloadFonts(), bergamot()],
  clearScreen: false,
  server: { port: 36480, strictPort: true },
  build: { target: "es2022" },
});
