import { useCallback, type PointerEvent, type ReactNode } from "react";
import { Shape } from "./Shape";

export type TileProps = { label: string; value: ReactNode; unit?: string; hero?: boolean; children?: ReactNode };

export function Tile({ label, value, unit, hero = false, children }: TileProps) {
  const onMove = useCallback((e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - box.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - box.top}px`);
  }, []);
  return (
    <Shape as="article" kind="mix" className={hero ? "tile hero-k" : "tile"} onPointerMove={onMove}>
      <i className="spot" aria-hidden="true" />
      <span className="lab">{label}</span>
      <span className="num">
        {value}
        {unit && <small>{unit}</small>}
      </span>
      {children}
    </Shape>
  );
}
