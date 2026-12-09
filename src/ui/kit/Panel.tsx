import { useId, type ReactNode } from "react";
import { Shape } from "./Shape";

export function tabWidthFor(title: string): number {
  return Math.max(168, Math.round(title.length * 9.6 + 72));
}

export type PanelProps = {
  title: string;
  tabWidth?: number;
  className?: string;
  children: ReactNode;
};

export function Panel({ title, tabWidth, className, children }: PanelProps) {
  const id = useId();
  return (
    <Shape as="section" kind="tab" className={["pane", className].filter(Boolean).join(" ")} tabWidth={tabWidth ?? tabWidthFor(title)} aria-labelledby={id}>
      <h2 className="tabt">
        <span id={id}>{title}</span>
        <i aria-hidden="true" />
      </h2>
      <div className="pbody">{children}</div>
    </Shape>
  );
}
