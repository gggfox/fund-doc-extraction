/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as costs from "../costs.js";
import type * as docStatus from "../docStatus.js";
import type * as env from "../env.js";
import type * as evals from "../evals.js";
import type * as events from "../events.js";
import type * as golden from "../golden.js";
import type * as jobs from "../jobs.js";
import type * as metrics from "../metrics.js";
import type * as modelConfig from "../modelConfig.js";
import type * as progress from "../progress.js";
import type * as queue from "../queue.js";
import type * as review from "../review.js";
import type * as stageActions from "../stageActions.js";
import type * as stages from "../stages.js";
import type * as views from "../views.js";
import type * as workflow from "../workflow.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  costs: typeof costs;
  docStatus: typeof docStatus;
  env: typeof env;
  evals: typeof evals;
  events: typeof events;
  golden: typeof golden;
  jobs: typeof jobs;
  metrics: typeof metrics;
  modelConfig: typeof modelConfig;
  progress: typeof progress;
  queue: typeof queue;
  review: typeof review;
  stageActions: typeof stageActions;
  stages: typeof stages;
  views: typeof views;
  workflow: typeof workflow;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  workflow: import("@convex-dev/workflow/_generated/component.js").ComponentApi<"workflow">;
};
