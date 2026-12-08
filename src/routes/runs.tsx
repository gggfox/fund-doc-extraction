import { createFileRoute } from "@tanstack/react-router";
import { RunsPage } from "../ui/RunsPage";

export const Route = createFileRoute("/runs")({ component: RunsPage });
