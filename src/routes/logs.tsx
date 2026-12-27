import { createFileRoute } from "@tanstack/react-router";
import { LogsPage } from "../ui/logs/LogsPage";

export const Route = createFileRoute("/logs")({ component: LogsPage });
