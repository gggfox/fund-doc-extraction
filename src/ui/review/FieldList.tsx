import { useCallback, type KeyboardEvent, type Ref } from "react";
import { formatValue, type ReviewItem } from "../../lib/reviewQueue";
import type { Id } from "../../../convex/_generated/dataModel";
import { Badge } from "../Badge";
import { COPY } from "../copy";
import { Pill } from "../kit/Pill";
import { shapeClass } from "../kit/Shape";
import { FieldEditor } from "./FieldEditor";

type Props = {
  jobId: Id<"jobs">;
  items: ReviewItem[];
  selected: string | null;
  checked: ReadonlySet<string>;
  rowRef: Ref<HTMLButtonElement>;
  onSelect: (path: string) => void;
  onShow: () => void;
  onChecked: (path: string, on: boolean) => void;
};

export function FieldList({ jobId, items, selected, checked, rowRef, onSelect, onShow, onChecked }: Props) {
  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLUListElement>) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const target = e.target;
      if (!(target instanceof HTMLButtonElement) || !target.classList.contains("frow")) return;
      const rows = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button.frow")];
      const next = rows[rows.indexOf(target) + (e.key === "ArrowDown" ? 1 : -1)];
      if (!next) return;
      e.preventDefault();
      next.focus();
      next.click();
    },
    [],
  );

  return (
    <>
      <p id="flist-help" className="visually-hidden">{COPY.review.listHelp}</p>
      <ul className="flist" aria-label={COPY.review.fieldList} aria-describedby="flist-help" onKeyDown={onKeyDown}>
        {items.map((item) => {
          const active = item.path === selected;
          return (
            <li key={item.path} className="fitem">
              <button
                type="button"
                ref={active ? rowRef : undefined}
                className={shapeClass("cut", true, item.issues.length > 0 ? "frow flagged" : "frow")}
                aria-pressed={active}
                onClick={() => onSelect(item.path)}
              >
                <span className="fpath">{item.path}</span>
                <span className="fval">{formatValue(item.field.value) || "-"}</span>
                <span className="fpills">
                  <Badge value={item.field.status} />
                  {item.issues.length > 0 && <Pill tone="review" icon="person">{COPY.review.flagged}</Pill>}
                  {checked.has(item.path) && <Pill tone="ok" icon="check">{COPY.review.checkedPill}</Pill>}
                </span>
              </button>
              {active && <FieldEditor key={`${item.path}:${formatValue(item.field.value)}`} jobId={jobId} item={item} checked={checked.has(item.path)} onShow={onShow} onChecked={(on) => onChecked(item.path, on)} />}
            </li>
          );
        })}
      </ul>
    </>
  );
}
