import { z } from "zod";
import { CONTACT, LICENSE, SITE, VERSION } from "./config";
import { QUESTIONS } from "./questions";

interface Property {
  description?: string;
  [key: string]: unknown;
}

/** The parameters of a question, as JSON Schema. */
export function parametersOf(input: z.ZodType): { name: string; required: boolean; schema: Property }[] {
  const schema = z.toJSONSchema(input, { io: "input" }) as { properties?: Record<string, Property>; required?: string[] };
  return Object.entries(schema.properties ?? {}).map(([name, property]) => ({
    name,
    required: schema.required?.includes(name) ?? false,
    schema: property,
  }));
}

const errorResponse = (description: string) => ({
  description,
  content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
});

export function openapi() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Who Got Grants API",
      version: VERSION,
      summary: "Public grants worldwide: calls that are open, and who has received money.",
      description: `Read-only and open, without a key. The same questions can be asked over MCP at ${SITE}/mcp. Free to use, also commercially, with credit and a link: "${LICENSE.credit}".`,
      license: { name: LICENSE.name, url: LICENSE.url },
      contact: { url: CONTACT },
    },
    servers: [{ url: SITE }],
    paths: Object.fromEntries(
      QUESTIONS.map((q) => [
        q.path,
        {
          get: {
            operationId: q.tool,
            summary: q.title,
            description: q.description,
            parameters: parametersOf(q.input).map(({ name, required, schema: { description, ...schema } }) => {
              const inPath = q.path.includes(`{${name}}`);
              return { name, in: inPath ? "path" : "query", required: inPath || required, description, schema };
            }),
            responses: {
              200: {
                description: "The answer",
                content: {
                  "application/json": {
                    schema: { allOf: [{ $ref: "#/components/schemas/Answer" }, { properties: { data: { description: q.returns } } }] },
                  },
                },
              },
              400: errorResponse("A parameter is missing, unknown or has a value that can't be used. The message says which."),
              404: errorResponse("There is no such record."),
              429: errorResponse("Too many calls. Wait the number of seconds in Retry-After."),
              503: errorResponse("The registry can't answer just now."),
            },
          },
        },
      ]),
    ),
    components: {
      schemas: {
        Answer: {
          type: "object",
          required: ["data", "attribution"],
          properties: {
            data: {},
            paging: {
              type: "object",
              required: ["page", "per_page", "has_more"],
              properties: { page: { type: "integer" }, per_page: { type: "integer" }, has_more: { type: "boolean" } },
            },
            notes: { type: "array", items: { type: "string" }, description: "What the reader must know to use the figures correctly." },
            attribution: {
              type: "object",
              required: ["name", "url", "credit", "homepage"],
              description: "The license of the collection and the credit it asks for.",
              properties: {
                name: { type: "string" },
                url: { type: "string", format: "uri" },
                credit: { type: "string" },
                homepage: { type: "string", format: "uri" },
              },
            },
          },
        },
        Error: {
          type: "object",
          required: ["error"],
          properties: {
            error: {
              type: "object",
              required: ["code", "message"],
              properties: { code: { type: "string" }, message: { type: "string" }, documentation: { type: "string", format: "uri" } },
            },
          },
        },
      },
    },
  };
}
