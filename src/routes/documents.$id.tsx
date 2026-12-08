import { createFileRoute } from "@tanstack/react-router";
import { DocumentDetailPage } from "../ui/DocumentDetailPage";
import type { Id } from "../../convex/_generated/dataModel";

function DetailRoute() {
  const { id } = Route.useParams();
  return <DocumentDetailPage jobId={id as Id<"jobs">} />;
}

export const Route = createFileRoute("/documents/$id")({ component: DetailRoute });
