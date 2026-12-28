import { useId, useState, type FormEvent } from "react";
import { nextZoom, parsePageNumber } from "../../lib/viewerLayout";
import { COPY } from "../copy";
import { Icon, type IconName } from "../kit/Icons";
import { shapeClass } from "../kit/Shape";

type Props = {
  current: number;
  count: number;
  zoom: number;
  onPage: (page: number) => void;
  onZoom: (zoom: number) => void;
};

function Tool({ name, label, off, onPress }: { name: IconName; label: string; off: boolean; onPress: () => void }) {
  return (
    <button type="button" className={shapeClass("cut", true, "btn tool")} aria-label={label} title={label} aria-disabled={off} onClick={() => !off && onPress()}>
      <Icon name={name} />
    </button>
  );
}

function PageForm({ current, count, onPage }: Pick<Props, "current" | "count" | "onPage">) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const page = parsePageNumber(draft ?? "", count);
    if (page !== null) onPage(page);
    setDraft(null);
  }

  return (
    <form className="page-form" onSubmit={onSubmit}>
      <label htmlFor={id} className="visually-hidden">{COPY.viewer.goTo}</label>
      <input id={id} inputMode="numeric" autoComplete="off" value={draft ?? String(current)} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} onBlur={() => setDraft(null)} />
      <span>{COPY.viewer.ofPages(count)}</span>
    </form>
  );
}

export function ViewerToolbar({ current, count, zoom, onPage, onZoom }: Props) {
  return (
    <div className="viewer-bar" role="group" aria-label={COPY.viewer.controls}>
      <div className="tools">
        <Tool name="up" label={COPY.viewer.previous} off={current <= 1} onPress={() => onPage(current - 1)} />
        <PageForm current={current} count={count} onPage={onPage} />
        <Tool name="down" label={COPY.viewer.next} off={current >= count} onPress={() => onPage(current + 1)} />
      </div>
      <div className="tools">
        <Tool name="minus" label={COPY.viewer.zoomOut} off={nextZoom(zoom, -1) === zoom} onPress={() => onZoom(nextZoom(zoom, -1))} />
        <output className="zoom">{Math.round(zoom * 100)}%</output>
        <Tool name="plus" label={COPY.viewer.zoomIn} off={nextZoom(zoom, 1) === zoom} onPress={() => onZoom(nextZoom(zoom, 1))} />
        <button type="button" className={shapeClass("cut", true, "btn tool")} aria-disabled={zoom === 1} onClick={() => onZoom(1)}>{COPY.viewer.fitWidth}</button>
      </div>
    </div>
  );
}
