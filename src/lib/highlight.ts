export type Segment = { text: string; match: boolean };

const SPACE_RUN = /\s+/g;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function highlightQuote(text: string, quote: string | null | undefined): Segment[] {
  const words = (quote ?? "").trim().split(SPACE_RUN).filter(Boolean);
  if (words.length === 0) return [{ text, match: false }];
  const found = new RegExp(words.map(escapeRegex).join("\\s+"), "i").exec(text);
  if (!found) return [{ text, match: false }];
  const end = found.index + found[0].length;
  return [
    { text: text.slice(0, found.index), match: false },
    { text: found[0], match: true },
    { text: text.slice(end), match: false },
  ].filter((s) => s.text.length > 0);
}
