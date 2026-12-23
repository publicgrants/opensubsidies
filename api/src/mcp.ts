import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { RequestError } from "./answer";
import { SITE, VERSION } from "./config";
import type { Env } from "./env";
import { QUESTIONS } from "./questions";

function server(env: Env): McpServer {
  const mcp = new McpServer(
    { name: "whogotgrants", title: "Who Got Grants", version: VERSION, websiteUrl: SITE },
    {
      instructions:
        "Public grants from official registers: calls that are open, and who has received money. Amounts are in their original currency, and in euro as amount_eur so they can be compared. Every answer has the source of each record, a link to its page, and notes on what the figures cover.",
    },
  );
  for (const q of QUESTIONS) {
    mcp.registerTool(
      q.tool,
      {
        title: q.title,
        description: q.description,
        inputSchema: q.input as z.ZodObject,
        annotations: { title: q.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (input: unknown) => {
        try {
          return { content: [{ type: "text" as const, text: JSON.stringify(await q.run(env, input)) }] };
        } catch (error) {
          if (!(error instanceof RequestError)) console.error(`${q.tool} failed`, error);
          const message = error instanceof RequestError ? error.message : "The registry could not answer just now. Try again in a minute.";
          return { isError: true, content: [{ type: "text" as const, text: message }] };
        }
      },
    );
  }
  return mcp;
}

/** A new server for each request: nothing is kept between calls. */
export const handleMcp = (request: Request, env: Env): Promise<Response> =>
  createMcpHandler(() => server(env), {
    responseMode: "json",
    // The message can quote the request, and with it what someone searched for.
    onerror: (error) => console.error("mcp", error.name),
  }).fetch(request);
