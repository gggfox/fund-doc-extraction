import { readE2EEnv } from "../env";
import { startStub } from "./openrouter";

const { E2E_STUB_PORT } = readE2EEnv();
await startStub(E2E_STUB_PORT);
console.log(`OpenRouter stub on http://127.0.0.1:${E2E_STUB_PORT}`);
