import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PipelinePage } from "../ui/pipeline/PipelinePage";

export const Route = createFileRoute("/pipeline")({
  validateSearch: (search: Record<string, unknown>): { job?: string } =>
    typeof search["job"] === "string" ? { job: search["job"] } : {},
  component: PipelineRoute,
});

function PipelineRoute() {
  const { job } = Route.useSearch();
  const navigate = useNavigate({ from: "/pipeline" });
  return <PipelinePage selected={job} onSelect={(id) => void navigate({ search: { job: id } })} />;
}
