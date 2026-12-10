import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { EICAR } from "./eicar";
import { buildPdf } from "./pdf";

type Golden = { pages: { page: number; text: string }[]; llm: { classification: unknown; w9: unknown } };

export const golden: Golden = JSON.parse(readFileSync("fixtures/eval/w9-filled.json", "utf8"));

const goldenLines = (golden.pages[0]?.text ?? "").split("\n");

export const NAME_LINE = "1 Name of entity/individual: Jane Example";

export function cleanW9(): Buffer {
  return buildPdf(goldenLines);
}

export function reviewW9(): Buffer {
  return buildPdf(goldenLines.map((l) => (l === NAME_LINE ? "1 Name of entity/individual: Zed Q. Placeholder-Person" : l)));
}

export function eicarPdf(): Buffer {
  return buildPdf(goldenLines, `${EICAR} ${randomUUID()}`);
}
