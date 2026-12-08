import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { z } from "zod";

export const BASELINE_PATH = "tests/commentRatchet.baseline.json";

const SCOPE = /^(src|convex|tests|scripts)\/.+\.(ts|tsx)$|^[^/]+\.ts$/;
const GENERATED = /_generated\/|routeTree\.gen\.ts$/;
const TOOL_DIRECTIVE = /eslint-|@ts-(expect-error|ignore|nocheck|check)|@vitest|^\/\/\/\s*<|istanbul|c8 ignore|v8 ignore|@license|@preserve|nosemgrep/;

export type Counts = Record<string, number>;

export function countComments(path: string, source: string): number {
  const kind = path.endsWith(".tsx") ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard;
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, kind, source);
  let count = 0;
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    const isComment = token === ts.SyntaxKind.SingleLineCommentTrivia || token === ts.SyntaxKind.MultiLineCommentTrivia;
    if (isComment && !TOOL_DIRECTIVE.test(scanner.getTokenText())) count++;
  }
  return count;
}

export function trackedFiles(): string[] {
  return execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 26 })
    .split("\0")
    .filter((path) => SCOPE.test(path) && !GENERATED.test(path));
}

export function scan(files: string[] = trackedFiles()): Counts {
  const counts: Counts = {};
  for (const file of files) {
    const count = countComments(file, readFileSync(file, "utf8"));
    if (count > 0) counts[file] = count;
  }
  return counts;
}

export function readBaseline(): Counts {
  return z.record(z.string(), z.number()).parse(JSON.parse(readFileSync(BASELINE_PATH, "utf8")));
}

export function growth(current: Counts, baseline: Counts): { file: string; count: number; allowed: number }[] {
  return Object.entries(current)
    .filter(([file, count]) => count > (baseline[file] ?? 0))
    .map(([file, count]) => ({ file, count, allowed: baseline[file] ?? 0 }));
}

export function lowered(current: Counts, baseline: Counts): Counts {
  const next: Counts = {};
  for (const [file, allowed] of Object.entries(baseline)) {
    const count = Math.min(allowed, current[file] ?? 0);
    if (count > 0) next[file] = count;
  }
  return next;
}

function write(counts: Counts): void {
  writeFileSync(BASELINE_PATH, `${JSON.stringify(counts, null, 2)}\n`);
}

function main(args: string[]): void {
  const current = scan();
  if (args.includes("--init")) return write(current);
  if (args.includes("--update")) return write(lowered(current, readBaseline()));
  const over = growth(current, readBaseline());
  for (const { file, count, allowed } of over) console.log(`${file}: ${count} comments, ${allowed} allowed`);
  process.exitCode = over.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
