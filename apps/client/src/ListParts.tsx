import { Archive, Cards, Clock, EnvelopeSimple, EnvelopeSimpleOpen, NotePencil, PushPin, Star, Trash, X } from "@phosphor-icons/react";
import type { Category, MessageSummary } from "./api";
import { CategoryPicker } from "./Categories";
import { WhenMenu } from "./WhenMenu";
import type { ListRow } from "./MessageList";
import { SortButton } from "./SortMenu";
import type { SortSpec } from "./listSort";

type Tab = "focused" | "other";

/**
 * Cabeçalho da lista: nome da pasta com "N não lidas · escopo" embaixo, Triagem e Novo email; depois o segmentado Foco/Outros
 * (setas esquerda/direita trocam de aba). No celular a linha de cima mostra só o escopo, acima do título grande.
 */
export function ListHead(p: {
  title: string; /** Conta ou "Todas as contas"; só existe com mais de uma conta. */ scope?: { label: string; color?: string };
  /** Não lidas da pasta aberta (0 quando não se sabe ou não se aplica). */ unreadCount: number;
  tabsOn: boolean; tab: Tab; unread: { focused: number; other: number }; onTab: (t: Tab) => void;
  /** Indicador do puxar para sincronizar, preso à borda de baixo do título. */ children?: React.ReactNode;
  /** Abre a triagem em cartões (só na Entrada com mensagens). */ onTriage?: () => void;
  /** Desktop: botão "Novo email". No celular quem escreve é o botão flutuante. */ onNew?: () => void;
  /** Painel de leitura embaixo ou desligado: as ações da mensagem e a busca entram nesta linha, entre o título e os botões. */ middle?: React.ReactNode;
  /** Ordem atual e abertura do menu "Ordenar por" (ausente = sem controle: busca, rascunhos, Hoje...). */
  sort?: SortSpec; onSort?: (x: number, y: number) => void;
}) {
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    p.onTab(p.tab === "focused" ? "other" : "focused");
    // O foco acompanha a aba ativa (roving tabindex), após o React aplicar o novo estado.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".focus-tabs [aria-selected=true]")?.focus());
  };
  /** Desktop: ícone na linha do cabeçalho, antes da Triagem. Celular: depois de Foco/Outros, como sempre. */
  const sortBtn = p.sort && p.onSort && <SortButton sort={p.sort} onOpen={p.onSort} />;
  const unread = p.unreadCount > 0 ? `${p.unreadCount} ${p.unreadCount === 1 ? "não lida" : "não lidas"}` : "";
  return (
    <div className="list-head">
      <div className="list-bar" data-wide={p.middle ? "" : undefined}>
        <div className="list-titles">
          <h2 className="list-title">{p.title}</h2>
          {(unread || p.scope) && (
            <p className="list-sub">
              {unread && <span className="list-unread">{unread}{p.scope && " · "}</span>}
              {p.scope && <span className="list-scope" data-acct-color={p.scope.color}>{p.scope.color && <span className="acct-dot" aria-hidden />}{p.scope.label}</span>}
            </p>
          )}
        </div>
        {p.middle}
        {p.onNew && sortBtn}
        {p.onTriage && (p.onNew ? (
          <button type="button" className="icon-btn triage-open" onClick={p.onTriage} aria-label="Triagem em cartões" title="Triagem em cartões (T)">
            <Cards size={17} aria-hidden />
          </button>
        ) : (
          <button type="button" className="btn small triage-open" onClick={p.onTriage} title="Triagem em cartões (T)">
            <Cards size={15} weight="duotone" aria-hidden />Triagem
          </button>
        ))}
        {p.onNew && (
          <button type="button" className="btn primary list-new" aria-label="Novo email" title="Novo email (Ctrl+N)" onClick={p.onNew}>
            <NotePencil size={17} aria-hidden />
          </button>
        )}
      </div>
      {p.tabsOn && (
        <div className="focus-tabs" role="tablist" aria-label="Foco e Outros" onKeyDown={onKey}>
          <button type="button" role="tab" id="tab-focused" aria-selected={p.tab === "focused"} tabIndex={p.tab === "focused" ? 0 : -1} onClick={() => p.onTab("focused")}>
            Foco{p.unread.focused > 0 && <span className="tab-n">{p.unread.focused}</span>}
          </button>
          <button type="button" role="tab" id="tab-other" aria-selected={p.tab === "other"} tabIndex={p.tab === "other" ? 0 : -1} onClick={() => p.onTab("other")}>
            Outros{p.unread.other > 0 && <span className="tab-n">{p.unread.other}</span>}
          </button>
        </div>
      )}
      {!p.onNew && sortBtn}
      {p.children}
    </div>
  );
}

/** Barra de ações em lote para as linhas marcadas. */
export function BulkBar(p: {
  rows: ListRow[]; checkedRows: ListRow[]; checked: MessageSummary[]; categories: Category[];
  canArchive: (m: MessageSummary) => boolean; canTrash: (m: MessageSummary) => boolean;
  onClear: () => void; onAll: () => void;
  archive: (m: MessageSummary[]) => void; remove: (m: MessageSummary[]) => void;
  markSeen: (m: MessageSummary[], seen: boolean) => void; toggleStar: (m: MessageSummary[]) => void;
  snooze: (m: MessageSummary[], at: number) => void; togglePin: (m: MessageSummary[]) => void;
  applyCategory: (m: MessageSummary[], id: string | null) => void;
}) {
  const list = p.checked;
  return (
    <div className="bulk" role="toolbar" aria-label="Ações em lote">
      <button className="icon-btn" onClick={p.onClear} aria-label="Limpar seleção" title="Limpar seleção (Esc)">
        <X size={15} weight="bold" />
      </button>
      <span className="bulk-count">{p.checkedRows.length} {p.checkedRows.length === 1 ? "selecionada" : "selecionadas"}</span>
      {p.checkedRows.length < p.rows.length && (
        <button className="btn ghost small" onClick={p.onAll}>Todas</button>
      )}
      <span className="bulk-actions">
        <button className="icon-btn" onClick={() => p.archive(list)} disabled={!list.some(p.canArchive)}
          aria-label="Arquivar" title="Arquivar (E)"><Archive size={16} weight="bold" /></button>
        <button className="icon-btn" onClick={() => p.remove(list)} disabled={!list.some(p.canTrash)}
          aria-label="Excluir" title="Excluir (Delete)"><Trash size={16} weight="bold" /></button>
        <button className="icon-btn" onClick={() => p.markSeen(list, true)}
          aria-label="Marcar como lida" title="Marcar como lida (Ctrl+Q)"><EnvelopeSimpleOpen size={16} weight="bold" /></button>
        <button className="icon-btn" onClick={() => p.markSeen(list, false)}
          aria-label="Marcar como não lida" title="Marcar como não lida (Ctrl+U)"><EnvelopeSimple size={16} weight="bold" /></button>
        <button className="icon-btn" onClick={() => p.toggleStar(list)}
          aria-label="Alternar estrela" title="Sinalizar (Insert)"><Star size={16} weight="bold" /></button>
        <WhenMenu className="icon-btn" label="Adiar" onPick={(at) => p.snooze(list, at)}><Clock size={16} weight="bold" /></WhenMenu>
        <button className="icon-btn" onClick={() => p.togglePin(list)}
          aria-label="Alternar fixar" title="Fixar no topo (P)"><PushPin size={16} weight="bold" /></button>
        <CategoryPicker className="icon-btn" categories={p.categories} onPick={(id) => p.applyCategory(list, id)}
          current={list.every((m) => m.category === list[0].category) ? list[0].category ?? null : undefined} />
      </span>
    </div>
  );
}
