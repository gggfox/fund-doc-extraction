import { useLayoutEffect, useState, type RefObject } from "react";
import { computeBeam, type Beam as BeamShape } from "./beamGeometry";

type Props = {
  rootRef: RefObject<HTMLElement | null>;
  rowRef: RefObject<HTMLElement | null>;
  markRef: RefObject<HTMLElement | null>;
  viewRef: RefObject<HTMLElement | null>;
  watch: string;
};

export function Beam({ rootRef, rowRef, markRef, viewRef, watch }: Props) {
  const [beam, setBeam] = useState<BeamShape | null>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const view = viewRef.current;
    if (!root || !view) return;
    const measure = () => {
      const row = rowRef.current;
      const mark = markRef.current;
      if (!row || !mark) return setBeam(null);
      setBeam(computeBeam(root.getBoundingClientRect(), row.getBoundingClientRect(), mark.getBoundingClientRect(), view.getBoundingClientRect()));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    view.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      view.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [rootRef, rowRef, markRef, viewRef, watch]);

  if (!beam) return null;
  return (
    <svg className="beam" aria-hidden="true" focusable="false">
      <path className="beam-case" d={beam.d} />
      <path className={beam.clipped ? "beam-line clipped" : "beam-line"} d={beam.d} />
      <circle className="beam-dot" cx={beam.x1} cy={beam.y1} r="4.5" />
      <rect className="beam-end" x={beam.x2 - 4} y={beam.y2 - 4} width="8" height="8" transform={`rotate(45 ${beam.x2} ${beam.y2})`} />
    </svg>
  );
}
