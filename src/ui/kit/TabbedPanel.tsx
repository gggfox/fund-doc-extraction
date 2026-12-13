import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Shape } from "./Shape";
import { tabWidthFor } from "./Panel";

export type PanelTab = { id: string; label: string; content: ReactNode };

export type TabbedPanelProps = {
  label: string;
  tabs: readonly PanelTab[];
  className?: string;
};

export function nextTabIndex(key: string, current: number, count: number): number | null {
  switch (key) {
    case "ArrowRight":
      return (current + 1) % count;
    case "ArrowLeft":
      return (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export function TabbedPanel({ label, tabs, className }: TabbedPanelProps) {
  const base = useId();
  const [active, setActive] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const titles = tabs.map((t) => t.label).join(" ");

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = nextTabIndex(e.key, index, tabs.length);
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    buttons.current[next]?.focus();
  }

  return (
    <Shape as="section" kind="tab" className={["pane", "tabbed", className].filter(Boolean).join(" ")} tabWidth={tabWidthFor(titles)} aria-label={label}>
      <div className="tabt" role="tablist" aria-label={label}>
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              buttons.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${base}-tab-${t.id}`}
            aria-selected={i === active}
            aria-controls={`${base}-panel-${t.id}`}
            tabIndex={i === active ? 0 : -1}
            className="ptab"
            onClick={() => setActive(i)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div key={t.id} role="tabpanel" id={`${base}-panel-${t.id}`} aria-labelledby={`${base}-tab-${t.id}`} className="pbody" hidden={i !== active}>
          {t.content}
        </div>
      ))}
    </Shape>
  );
}
