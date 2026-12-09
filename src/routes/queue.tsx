import { createFileRoute } from "@tanstack/react-router";
import { QueuePage } from "../ui/QueuePage";

export const Route = createFileRoute("/queue")({ component: QueuePage });
