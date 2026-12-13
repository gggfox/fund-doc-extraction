export const SHORT_NAME_MAX = 40;

const EXTENSION = /\.[A-Za-z0-9]{1,8}$/;
const TAIL_BEYOND_EXTENSION = 10;

export function shortName(name: string, max: number = SHORT_NAME_MAX): string {
  const chars = Array.from(name);
  if (chars.length <= max) return name;
  const extension = EXTENSION.exec(name)?.[0] ?? "";
  const budget = max - 1;
  const tail = Math.min(Array.from(extension).length + TAIL_BEYOND_EXTENSION, Math.floor(budget / 2));
  const head = budget - tail;
  return `${chars.slice(0, head).join("")}…${chars.slice(chars.length - tail).join("")}`;
}
