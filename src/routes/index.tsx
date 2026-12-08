import { createFileRoute } from "@tanstack/react-router";
import { DocumentsPage } from "../ui/DocumentsPage";

export const Route = createFileRoute("/")({ component: DocumentsPage });
