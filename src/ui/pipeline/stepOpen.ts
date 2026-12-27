import { createContext } from "react";
import type { Stage } from "../../lib/pipelineGraph";

export type OpenStep = (step: Stage) => void;

export const StepOpen = createContext<OpenStep | null>(null);
