import { createContext } from "react";
import type { Stage } from "../../lib/stageNames";

export type OpenStep = (step: Stage) => void;

export const StepOpen = createContext<OpenStep | null>(null);
