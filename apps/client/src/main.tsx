// Primeiro import: dispara a carga inicial no núcleo enquanto o resto do bundle ainda está sendo avaliado.
import { bootReady } from "./boot";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource-variable/newsreader";
import "./themes.css";
import "./styles.css";
import "./motion.css";
import "./safeArea";
import { startMotion } from "./motion";
import App from "./App";

declare global {
  interface Window {
    /** Etapas da abertura para o logcat (public/boot-guard.js); ausente se o vigia não carregou. */
    renanmailBootLog?: (msg: string) => void;
  }
}

window.renanmailBootLog?.("ui: bundle iniciou");
startMotion();

const root = createRoot(document.getElementById("root")!);
// A janela fica invisível até as preferências chegarem (`data-ready`): a espera troca a casca vazia pela primeira tela já completa.
void bootReady.then(() => root.render(
  <StrictMode>
    <App />
  </StrictMode>,
));
