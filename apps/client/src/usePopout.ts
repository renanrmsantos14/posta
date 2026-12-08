// Ligação do App com as janelas separadas (popout.ts): o que cada tipo de janela faz ao abrir, ao mudar e ao fechar.
import { useEffect, useRef } from "react";
import { api, type MessageDetail } from "./api";
import type { ComposeInit } from "./Composer";
import { closeSelf, interceptClose, janela, onHandOffSend, onOtherWindowChanged, setWindowTitle, solo, takeComposeInit } from "./popout";

interface Deps {
  /** Contas carregadas: dá para abrir a mensagem ou o Composer. */
  ready: boolean;
  full: boolean;
  selectedId: number | null;
  detail: MessageDetail | null;
  compose: ComposeInit | null;
  select: (id: number, keyboard: boolean, alone: boolean) => unknown;
  openComposer: (init: ComposeInit) => void;
  /** Envio com "Desfazer" (só a principal usa: recebe os envios das secundárias). */
  send: (d: ComposeInit) => void;
  /** Principal: recarrega lista, contadores e rascunhos depois de mudança feita noutra janela. */
  refresh: () => void;
}

/** Fecha o Composer aberto pelo mesmo caminho do Esc (grava o rascunho antes de sair). */
const escapeComposer = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

export function usePopout(d: Deps) {
  const latest = useRef(d);
  latest.current = d;
  /** A janela já mostrou o que veio abrir (antes disso, `full` falso ou compose nulo não fecham nada). */
  const started = useRef(false);
  /** O X da janela foi clicado com o Composer aberto: fecha assim que o rascunho for gravado. */
  const closing = useRef(false);

  // Principal: mudanças feitas nas outras janelas e envios que elas passaram para cá.
  useEffect(() => {
    if (solo) return;
    const offs = [onOtherWindowChanged(() => latest.current.refresh()), onHandOffSend((c) => latest.current.send(c))];
    return () => offs.forEach((f) => f());
  }, []);

  // Secundária: abre o que veio abrir quando as contas chegam (uma vez só: o pacote da escrita é lido uma vez).
  const begun = useRef(false);
  useEffect(() => {
    if (!d.ready || begun.current) return;
    begun.current = true;
    if (janela.kind === "mensagem") {
      void Promise.resolve(latest.current.select(janela.id, false, true)).then(() => { started.current = true; });
    } else if (janela.kind === "escrita") {
      takeComposeInit(janela.draft).then((init) => {
        if (!init) return closeSelf();
        setWindowTitle(init.subject || init.title);
        latest.current.openComposer(init);
        started.current = true;
      }).catch(() => closeSelf());
    }
  }, [d.ready]);

  // Janela da mensagem: saiu da mensagem (Esc, voltar, excluída ou arquivada aqui) fecha a janela.
  useEffect(() => {
    if (janela.kind !== "mensagem" || !started.current) return;
    if (!d.full || d.selectedId !== janela.id) closeSelf();
  }, [d.full, d.selectedId]);

  // Título da janela da mensagem: o assunto.
  const subject = d.detail?.id === (janela.kind === "mensagem" ? janela.id : -1) ? d.detail.subject : null;
  useEffect(() => { if (subject !== null) setWindowTitle(subject || "(sem assunto)"); }, [subject]);

  // Janela da mensagem: excluída, movida para a lixeira ou conta removida noutra janela também fecha esta.
  useEffect(() => {
    if (janela.kind !== "mensagem") return;
    const id = janela.id;
    let role: string | null | undefined;
    return onOtherWindowChanged(() => {
      api.open(id).then((m) => {
        if (!m) return closeSelf();
        if (role === undefined) role = latest.current.detail?.role ?? m.role;
        if (m.role !== role && m.role === "trash") closeSelf();
      }).catch(() => closeSelf());
    }, true);
  }, []);

  // Secundária: Composer fechado (enviado, descartado, guardado) fecha a janela de escrita; X com Composer aberto grava antes.
  const composing = !!d.compose;
  useEffect(() => {
    if (!solo || composing || !started.current) return;
    if (janela.kind === "escrita" || closing.current) closeSelf();
  }, [composing]);
  useEffect(() => {
    if (!solo) return;
    return interceptClose(() => {
      if (!latest.current.compose) return closeSelf();
      closing.current = true;
      escapeComposer();
    });
  }, []);
}
