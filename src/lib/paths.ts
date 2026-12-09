import { z } from "zod";
import { isRecord } from "./isRecord";

function tokens(path: string): (string | number)[] {
  return [...path.matchAll(/([^.[\]]+)|\[(\d+)\]/g)].map((m) => (m[2] !== undefined ? Number(m[2]) : m[1] ?? ""));
}

export function getByPath(root: unknown, path: string): unknown {
  let node = root;
  for (const t of tokens(path)) node = isRecord(node) ? node[t] : undefined;
  return node;
}

export function setByPath(root: unknown, path: string, value: unknown): boolean {
  const ts = tokens(path);
  let node = root;
  for (const t of ts.slice(0, -1)) node = isRecord(node) ? node[t] : undefined;
  const last = ts[ts.length - 1];
  if (!isRecord(node) || last === undefined || !(last in node)) return false;
  node[last] = value;
  return true;
}

const FieldViewSchema = z.object({
  value: z.unknown().optional(),
  status: z.string().optional(),
  evidence: z.object({ page: z.number().optional() }).nullable().optional(),
});
export type FieldView = z.infer<typeof FieldViewSchema>;

export function readField(root: unknown, path: string): FieldView | undefined {
  const parsed = FieldViewSchema.safeParse(getByPath(root, path));
  return parsed.success ? parsed.data : undefined;
}
