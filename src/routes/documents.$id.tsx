import { createFileRoute } from "@tanstack/react-router";
import { DocumentDetailPage } from "../ui/DocumentDetailPage";
import { isJobId } from "../ui/jobId";

function DetailRoute() {
  const { id } = Route.useParams();
  if (!isJobId(id)) return <p>Document not found.</p>;
  return <DocumentDetailPage jobId={id} />;
}

export const Route = createFileRoute("/documents/$id")({ component: DetailRoute });
