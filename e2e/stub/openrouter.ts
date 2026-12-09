import { createServer, type IncomingMessage, type Server } from "node:http";
import { z } from "zod";
import { golden } from "../fixtures";

const Body = z.object({ response_format: z.object({ json_schema: z.object({ name: z.string() }) }) });

const answers: Record<string, unknown> = { classification: golden.llm.classification, w9: golden.llm.w9 };

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk as Uint8Array));
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function startStub(port: number): Promise<Server> {
  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200).end("ok");
      return;
    }
    void (async () => {
      const parsed = req.method === "POST" && req.url?.endsWith("/chat/completions") ? Body.safeParse(await readBody(req)) : null;
      const answer = parsed?.success ? answers[parsed.data.response_format.json_schema.name] : undefined;
      if (answer === undefined) {
        res.writeHead(400).end("No recorded answer.");
        return;
      }
      const content = JSON.stringify(answer);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0 } }));
    })();
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
