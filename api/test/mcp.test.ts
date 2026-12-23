import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { sync } from "../src/sync";
import { award, fetchApi, grant, registry } from "./registry";

let client: Client;
beforeEach(async () => {
  const r = await registry();
  await r.load("grants", "GB", [grant("a", { title: "Battery recycling" })]);
  await r.load("awards", "NO", [award("1")]);
  await sync(r.env);
  client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("https://whogotgrants.com/mcp"), {
      fetch: (url, init) => fetchApi(r.env, new URL(String(url)).pathname, init as RequestInit),
    }),
  );
});
afterEach(() => client.close());

const ask = async (name: string, args: Record<string, unknown> = {}) => {
  const result = await client.callTool({ name, arguments: args });
  return { isError: result.isError, text: (result.content as { text: string }[])[0]!.text };
};

test("the directory's rules for tools are kept", async () => {
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name)).toEqual([
    "search_grants",
    "get_grant",
    "search_awards",
    "get_recipient",
    "get_statistics",
    "get_coverage",
  ]);
  for (const tool of tools) {
    expect(tool.annotations?.title).toBeTruthy();
    expect(tool.annotations?.readOnlyHint).toBe(true);
    for (const property of Object.values(tool.inputSchema.properties ?? {})) expect(property).toHaveProperty("description");
  }
});

test("every tool answers", async () => {
  const found = JSON.parse((await ask("search_grants", { q: "battery" })).text);
  expect(found.data[0].title).toBe("Battery recycling");
  expect(found.attribution.credit).toContain("whogotgrants.com");
  expect(JSON.parse((await ask("get_grant", { id: found.data[0].id })).text).data.id).toBe(found.data[0].id);
  expect(JSON.parse((await ask("search_awards", { funder: "Enova" })).text).data).toHaveLength(1);
  expect(JSON.parse((await ask("get_recipient", { recipient: "Havkraft AS" })).text).data.found).toBe(true);
  expect(JSON.parse((await ask("get_statistics")).text).data).toHaveLength(1);
  expect(JSON.parse((await ask("get_coverage")).text).data.countries).toHaveLength(2);
});

test("a wrong call says what to change", async () => {
  expect(await ask("get_grant", { id: "x" })).toMatchObject({ isError: true, text: expect.stringContaining("No grant has the id") });
  expect(await ask("search_awards")).toMatchObject({ isError: true, text: expect.stringContaining("at least one of") });
  expect(await ask("search_grants", { country: "Norway" })).toMatchObject({ isError: true, text: expect.stringContaining("two-letter code") });
});
