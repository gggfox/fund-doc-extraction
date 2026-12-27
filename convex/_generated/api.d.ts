/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as costs from "../costs.js";
import type * as docStatus from "../docStatus.js";
import type * as env from "../env.js";
import type * as evals from "../evals.js";
import type * as events from "../events.js";
import type * as golden from "../golden.js";
import type * as http from "../http.js";
import type * as jobs from "../jobs.js";
import type * as lib_guard from "../lib/guard.js";
import type * as metrics from "../metrics.js";
import type * as migrations from "../migrations.js";
import type * as modelConfig from "../modelConfig.js";
import type * as progress from "../progress.js";
import type * as queue from "../queue.js";
import type * as references from "../references.js";
import type * as reprocess from "../reprocess.js";
import type * as review from "../review.js";
import type * as sourceFile from "../sourceFile.js";
import type * as stageActions from "../stageActions.js";
import type * as stages from "../stages.js";
import type * as stepLogs from "../stepLogs.js";
import type * as tenants from "../tenants.js";
import type * as users from "../users.js";
import type * as views from "../views.js";
import type * as workflow from "../workflow.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  costs: typeof costs;
  docStatus: typeof docStatus;
  env: typeof env;
  evals: typeof evals;
  events: typeof events;
  golden: typeof golden;
  http: typeof http;
  jobs: typeof jobs;
  "lib/guard": typeof lib_guard;
  metrics: typeof metrics;
  migrations: typeof migrations;
  modelConfig: typeof modelConfig;
  progress: typeof progress;
  queue: typeof queue;
  references: typeof references;
  reprocess: typeof reprocess;
  review: typeof review;
  sourceFile: typeof sourceFile;
  stageActions: typeof stageActions;
  stages: typeof stages;
  stepLogs: typeof stepLogs;
  tenants: typeof tenants;
  users: typeof users;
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
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authGithub: import("@convex-dev/auth/components/github/_generated/component.js").ComponentApi<"authGithub">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
};
