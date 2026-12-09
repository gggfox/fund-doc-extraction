import { ENV_KEYS, readEnv } from "../src/lib/env";

export const convexEnv = () => readEnv(Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]])));
