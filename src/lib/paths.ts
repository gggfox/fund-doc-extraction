function tokens(path: string): (string | number)[] {
  return [...path.matchAll(/([^.[\]]+)|\[(\d+)\]/g)].map((m) => (m[2] !== undefined ? Number(m[2]) : m[1] ?? ""));
}

export function getByPath(root: unknown, path: string): unknown {
  let node = root as any;
  for (const t of tokens(path)) node = node?.[t];
  return node;
}

export function setByPath(root: unknown, path: string, value: unknown): boolean {
  const ts = tokens(path);
  let node = root as any;
  for (const t of ts.slice(0, -1)) node = node?.[t];
  const last = ts[ts.length - 1];
  if (node === null || typeof node !== "object" || last === undefined || !(last in node)) return false;
  node[last] = value;
  return true;
}
