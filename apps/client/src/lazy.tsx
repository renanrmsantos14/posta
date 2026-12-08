// Telas pesadas que não aparecem na abertura (Escrever, Configurações, nova conta, Triagem) ficam fora do pacote inicial.
// Elas são baixadas logo depois, com a janela ociosa: quando o usuário abre uma, o código já está na memória.
import { lazy, Suspense, useState, type ComponentType, type ReactNode } from "react";

interface LazyScreen<P> {
  (props: P): ReactNode;
  /** Baixa o código da tela (uma vez só). */
  preload: () => Promise<unknown>;
}

export function lazyScreen<P extends object>(load: () => Promise<ComponentType<P>>): LazyScreen<P> {
  let Ready: ComponentType<P> | undefined;
  let pending: Promise<ComponentType<P>> | undefined;
  // Falhou (ex.: pré-carga ociosa sem o arquivo): esquece a tentativa, para a abertura da tela pedir de novo.
  const preload = () => (pending ??= load().then((C) => (Ready = C), (e) => { pending = undefined; throw e; }));
  const Lazy = lazy(() => preload().then((C) => ({ default: C })));
  function Screen(props: P) {
    // Decidido na montagem: trocar de caminho com a tela aberta a remontaria (e o Escrever perderia o texto).
    const [Direct] = useState(() => Ready);
    if (Direct) return <Direct {...props} />;
    return <Suspense fallback={null}><Lazy {...props} /></Suspense>;
  }
  return Object.assign(Screen, { preload });
}

/** Baixa as telas quando a janela fica ociosa depois da abertura. */
export function preloadWhenIdle(screens: { preload: () => Promise<unknown> }[]) {
  const run = () => screens.forEach((s) => s.preload().catch(() => {}));
  // O WebKit (Linux) não tem `requestIdleCallback`.
  if ("requestIdleCallback" in window) {
    const id = window.requestIdleCallback(run, { timeout: 3000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(run, 1200);
  return () => clearTimeout(id);
}
