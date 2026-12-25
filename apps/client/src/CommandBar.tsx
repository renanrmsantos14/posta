// Barra de ações do cabeçalho do leitor: só ícones, numa linha. O que não cabe na largura sai pelo fim e vai para o
// "Mais", junto com os comandos que nunca têm lugar na barra (`extra`).
import { useLayoutEffect, useRef, useState } from "react";
import type { Icon } from "@phosphor-icons/react";
import { DotsThree } from "@phosphor-icons/react";
import { ContextMenu, type MenuItem, type MenuState } from "./ContextMenu";

export interface Cmd {
  id: string;
  label: string;
  icon: Icon;
  /** Grupos vizinhos são separados por uma linha fina. */
  group: number;
  kbd?: string;
  primary?: boolean;
  pressed?: boolean;
  disabled?: boolean;
  /** Mora sempre no "Mais". */
  extra?: boolean;
  /** Ação direta. */
  run?: () => void;
  /** Ou um menu (Mover, Adiar, Categorias): abre sob o botão e vira submenu dentro do "Mais". */
  menu?: () => MenuItem[];
}

type ToolbarSize = "s" | "m" | "l";
const ICON = { s: 16, m: 18, l: 20 } as const;

const asItem = (c: Cmd): MenuItem => c.menu
  ? { label: c.label, icon: c.icon, disabled: c.disabled, items: c.menu() }
  : { label: c.label, icon: c.icon, kbd: c.kbd, disabled: c.disabled, onSelect: c.run };

export function CommandBar({ cmds: all, size = "m", labels = false, hidden }: { cmds: Cmd[]; size?: ToolbarSize; labels?: boolean; hidden?: Set<string> }) {
  const cmds = hidden?.size ? all.filter((c) => !hidden.has(c.id)) : all;
  const shown = cmds.filter((c) => !c.extra);
  const bar = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(shown.length);
  const [menu, setMenu] = useState<MenuState | null>(null);

  // Quantos botões cabem antes do "Mais". Os que sobram continuam no DOM (invisíveis, depois do "Mais") para a conta
  // poder ser refeita quando a coluna alarga; só a largura de cada um entra, não a posição.
  const widths = shown.map((c) => (labels ? c.label : c.id)).join() + size;
  useLayoutEffect(() => {
    const host = bar.current;
    if (!host) return;
    const gap = parseFloat(getComputedStyle(host).columnGap) || 0;
    const measure = () => {
      let room = host.clientWidth - (host.querySelector<HTMLElement>(".cmd-more")?.offsetWidth ?? 0);
      let n = 0;
      for (const el of host.querySelectorAll<HTMLElement>("[data-cmd]")) {
        room -= el.offsetWidth + gap;
        if (room < 0) break;
        n++;
      }
      setFit(n);
    };
    const watch = new ResizeObserver(measure);
    watch.observe(host);
    return () => watch.disconnect();
  }, [widths]);

  const open = (items: MenuItem[], label: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4, items, label });
  };
  const more = [...shown.slice(fit), ...cmds.filter((c) => c.extra)];

  return (
    <>
      <div ref={bar} className="cmdbar" role="toolbar" aria-label="Ações da mensagem" data-size={size} data-labels={labels || undefined}>
        {shown.map((c, i) => (
          <span key={c.id} className="cmd-slot" data-cmd={c.id} data-over={i >= fit || undefined}>
            {i > 0 && shown[i - 1].group !== c.group && <span className="cmd-sep" aria-hidden />}
            <button type="button" className="cmd" data-primary={c.primary || undefined} aria-label={c.label} title={c.kbd ? `${c.label} (${c.kbd})` : c.label}
              aria-pressed={c.pressed} aria-haspopup={c.menu ? "menu" : undefined} disabled={c.disabled}
              onClick={(e) => (c.menu ? open(c.menu(), c.label, e.currentTarget) : c.run?.())}>
              <c.icon size={ICON[size]} weight={c.pressed ? "fill" : "regular"} aria-hidden />
              {labels && <span className="cmd-label">{c.label}</span>}
            </button>
          </span>
        ))}
        <button type="button" className="cmd cmd-more" aria-label="Mais ações" title="Mais ações" aria-haspopup="menu" disabled={!more.length}
          onClick={(e) => open(more.map(asItem), "Mais ações", e.currentTarget)}>
          <DotsThree size={ICON[size] + 2} weight="bold" aria-hidden />
        </button>
      </div>
      {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
    </>
  );
}
