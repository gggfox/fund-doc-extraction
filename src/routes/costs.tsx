import { createFileRoute } from "@tanstack/react-router";
import { CostPage } from "../ui/CostPage";

export const Route = createFileRoute("/costs")({ component: CostPage });
