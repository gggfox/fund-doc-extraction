import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { EICAR } from "./eicar";
import { buildPagesPdf, buildPdf } from "./pdf";

type Golden = { pages: { page: number; text: string }[]; llm: { classification: unknown; w9: object } };

export const golden: Golden = JSON.parse(readFileSync("fixtures/eval/w9-filled.json", "utf8"));

const goldenLines = (golden.pages[0]?.text ?? "").split("\n");

export const NAME_LINE = "1 Name of entity/individual: Jane Example";

export const BUSINESS_NAME = "Example Consulting LLC";

export function cleanW9(): Buffer {
  return buildPdf(goldenLines);
}

export function reviewW9(): Buffer {
  return buildPdf(goldenLines.map((l) => (l === NAME_LINE ? "1 Name of entity/individual: Zed Q. Placeholder-Person" : l)));
}

export function eicarPdf(): Buffer {
  return buildPdf(goldenLines, `${EICAR} ${randomUUID()}`);
}

export const PACKET_PAGES = ["1-2", "3"] as const;

export function packetW9(): Buffer {
  const first = goldenLines.slice(0, 12);
  return buildPagesPdf([[...first, "Form W-9 Page 1"], [...first, "Form W-9 Page 2"], [...first, "Form W-9 Page 1"]]);
}

export const LONG_PAGES = 14;

export function longW9(): Buffer {
  const appendix = (page: number) => [`Appendix ${page}`, ...Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of the appendix on page ${page}.`)];
  return buildPagesPdf([goldenLines.filter((l) => !l.includes(BUSINESS_NAME)), ...Array.from({ length: LONG_PAGES - 1 }, (_, i) => appendix(i + 2))]);
}
