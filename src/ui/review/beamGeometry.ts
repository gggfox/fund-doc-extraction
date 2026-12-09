export type Box = { left: number; top: number; right: number; bottom: number };
export type Beam = { d: string; x1: number; y1: number; x2: number; y2: number; clipped: boolean };

const EDGE_GAP = 6;

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), Math.max(lo, hi));

export function tracePath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = x2 - x1;
  const dy = Math.abs(y2 - y1);
  if (dx <= dy) return `M ${x1} ${y1} L ${x2} ${y2}`;
  return `M ${x1} ${y1} H ${x2 - dy} L ${x2} ${y2}`;
}

export function computeBeam(root: Box, row: Box, mark: Box, view: Box): Beam {
  const x1 = row.right - root.left;
  const y1 = (row.top + row.bottom) / 2 - root.top;
  const midY = (mark.top + mark.bottom) / 2;
  const visible = mark.bottom > view.top && mark.top < view.bottom;
  const y2 = clamp(midY, view.top + EDGE_GAP, view.bottom - EDGE_GAP) - root.top;
  const x2 = Math.max(mark.left, view.left + 1) - root.left;
  return { d: tracePath(x1, y1, x2, y2), x1, y1, x2, y2, clipped: !visible };
}
