import { createFileRoute } from "@tanstack/react-router";
import { COPY } from "../ui/copy";
import { ComparePage } from "../ui/ComparePage";

type Search = { a?: string; b?: string };

function CompareRoute() {
  const { a, b } = Route.useSearch();
  if (a === undefined || b === undefined) return (
      <>
        <h1>{COPY.headings.compare}</h1>
        <p>{COPY.compare.missing}</p>
      </>
    );
  return <ComparePage a={a} b={b} />;
}

export const Route = createFileRoute("/compare")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search["a"] === "string" ? { a: search["a"] } : {}),
    ...(typeof search["b"] === "string" ? { b: search["b"] } : {}),
  }),
  component: CompareRoute,
});
