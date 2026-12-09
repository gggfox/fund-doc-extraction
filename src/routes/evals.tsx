import { createFileRoute } from "@tanstack/react-router";
import { EvalsPage } from "../ui/evals/EvalsPage";

export const Route = createFileRoute("/evals")({ component: EvalsPage });
