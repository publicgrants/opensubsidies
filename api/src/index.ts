import { z } from "zod";
import { RequestError } from "./answer";
import { SITE } from "./config";
import { docsHtml, docsMarkdown } from "./docs";
import type { Env } from "./env";
import { withinLimit } from "./limit";
import { handleMcp } from "./mcp";
import { openapi, parametersOf } from "./openapi";
import { QUESTIONS, type Question } from "./questions";
import { sync } from "./sync";

const OPEN_TO_ALL = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, POST, OPTIONS",
  "access-control-allow-headers": "content-type, accept, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name, last-event-id",
  "access-control-max-age": "86400",
};
const FRESH_FOR = 300; // seconds

function reply(body: string, type: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": `${type}; charset=utf-8`,
      "cache-control": status === 200 ? `public, max-age=${FRESH_FOR}` : "no-store",
      ...headers,
    },
  });
}

const failure = (error: RequestError | null) =>
  reply(
    JSON.stringify({
      error: {
        code: error?.code ?? "unavailable",
        message: error?.message ?? "The registry could not answer just now. Try again in a minute.",
        documentation: `${SITE}/api`,
      },
    }),
    "application/json",
    error?.status ?? 503,
    error?.status === 429 ? { "retry-after": "60" } : error?.status === 405 ? { allow: "GET, HEAD, OPTIONS" } : {},
  );

const wantsMarkdown = (request: Request) => /text\/markdown/.test(request.headers.get("accept") ?? "");

/** Finds the question for an address and the value of the `{name}` at its end. */
function match(path: string): { question: Question; params: Record<string, string> } | null {
  for (const question of QUESTIONS) {
    const [base = "", name] = question.path.split(/\/\{(.+)\}$/);
    if (!name && path === base) return { question, params: {} };
    if (name && path.startsWith(`${base}/`) && path.length > base.length + 1) {
      try {
        return { question, params: { [name]: decodeURIComponent(path.slice(base.length + 1)) } };
      } catch {
        throw new RequestError(400, "bad_request", "The address contains a character that is not encoded correctly.");
      }
    }
  }
  return null;
}

async function api(url: URL, env: Env): Promise<Response> {
  const found = match(url.pathname.replace(/\/+$/, ""));
  if (!found) throw new RequestError(404, "not_found", `There is nothing at ${url.pathname}. See ${SITE}/api for the addresses.`);
  // An empty field in a form means that the filter isn't used.
  const query = Object.fromEntries([...url.searchParams].filter(([, value]) => value !== ""));
  const input = found.question.input.safeParse({ ...query, ...found.params });
  if (!input.success) throw new RequestError(400, "bad_request", explain(input.error, found.question));
  return reply(JSON.stringify(await found.question.run(env, input.data)), "application/json");
}

function explain(error: z.ZodError, question: Question): string {
  const unknown = error.issues.flatMap((issue) => (issue.code === "unrecognized_keys" ? issue.keys : []));
  if (unknown.length) {
    const known = parametersOf(question.input).map((p) => p.name);
    return `Unknown parameter: ${unknown.join(", ")}. ${known.length ? `Use ${known.join(", ")}.` : "This address takes none."}`;
  }
  return error.issues.map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message)).join(" ");
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (!(await withinLimit(env, request)))
    throw new RequestError(429, "too_many_requests", "Too many calls from this address. Wait a minute and try again.");
  if (url.pathname === "/mcp") return handleMcp(request, env);
  if (request.method !== "GET" && request.method !== "HEAD")
    throw new RequestError(405, "method_not_allowed", "The API is read-only. Use GET.");
  switch (url.pathname) {
    case "/api":
      return wantsMarkdown(request)
        ? reply(docsMarkdown(), "text/markdown", 200, { vary: "accept" })
        : reply(docsHtml(), "text/html", 200, { vary: "accept" });
    case "/api.md":
      return reply(docsMarkdown(), "text/markdown");
    case "/openapi.json":
    case "/api/openapi.json":
      return reply(JSON.stringify(openapi()), "application/json");
    default:
      return api(url, env);
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    let response: Response;
    try {
      response = await route(request, env);
    } catch (error) {
      if (!(error instanceof RequestError)) console.error("request failed", error);
      response = failure(error instanceof RequestError ? error : null);
    }
    response = new Response(request.method === "HEAD" ? null : response.body, response);
    for (const [name, value] of Object.entries(OPEN_TO_ALL)) response.headers.set(name, value);
    return response;
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(sync(env));
  },
} satisfies ExportedHandler<Env>;
