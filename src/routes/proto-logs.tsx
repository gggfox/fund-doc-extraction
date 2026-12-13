import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ProtoLogs, type ProtoSearch } from "../ui/proto/ProtoLogs";

const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : undefined);

export const Route = createFileRoute("/proto-logs")({
  validateSearch: (s: Record<string, unknown>): ProtoSearch => {
    const out: ProtoSearch = {};
    const m = str(s["m"]);
    const p = str(s["p"]);
    const open = str(s["open"]);
    if (m) out.m = m;
    if (p) out.p = p;
    if (open) out.open = open;
    return out;
  },
  component: Page,
});

function Page() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/proto-logs" });
  return <ProtoLogs search={search} onSearch={(s) => void navigate({ search: s })} />;
}
