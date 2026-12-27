import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from "react";
import { COPY } from "../copy";
import { shapeClass } from "../kit/Shape";

type Props = { title: string; filename: string | null; onClose: () => void; children: ReactNode };

const LIGHT_DISMISS = { closedby: "any" } as const;

function closeOnBackdrop(e: MouseEvent<HTMLDialogElement>) {
  const dialog = e.currentTarget;
  if ("closedBy" in HTMLDialogElement.prototype || e.target !== dialog) return;
  const box = dialog.getBoundingClientRect();
  const inside = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
  if (!inside) dialog.close();
}

export function LogModal({ title, filename, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} className="log-modal" aria-labelledby={titleId} onClose={onClose} onClick={closeOnBackdrop} {...LIGHT_DISMISS}>
      <form method="dialog" className="log-head">
        <h2 id={titleId}>{title}</h2>
        <button type="submit" className={shapeClass("cut", true, "btn")}>
          {COPY.logs.close}
        </button>
      </form>
      {filename !== null && <p className="muted">{filename}</p>}
      {children}
    </dialog>
  );
}
