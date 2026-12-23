import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
// @ts-expect-error The registry jobs are plain JavaScript.
import { save, toRecord } from "../../registry/store.mjs";
import type { Env } from "../src/env";
import worker from "../src/index";

const read = (path: string) => readFileSync(fileURLToPath(import.meta.resolve(path)), "utf8");

/** D1 on top of Node's own SQLite, with the limits that matter here. */
function d1(sqlite: DatabaseSync): D1Database {
  const prepare = (sql: string, values: unknown[] = []): { bind: unknown; all: unknown; run: unknown } => {
    const all = async () => {
      if (values.length > 100) throw new Error("D1 allows 100 values per statement");
      return { results: sqlite.prepare(sql).all(...(values as string[])) };
    };
    return { bind: (...bound: unknown[]) => prepare(sql, bound), all, run: all };
  };
  return {
    prepare,
    batch: async (statements: { all(): Promise<unknown> }[]) => {
      sqlite.exec("BEGIN");
      for (const statement of statements) await statement.all();
      sqlite.exec("COMMIT");
    },
  } as unknown as D1Database;
}

/** Kroner per euro, a round number so that the tests can be read. */
const RATES = new Map([["NOK", new Map([[2023, 10], [2024, 10], [2025, 10]])]]);

type Row = Record<string, unknown>;

/** A registry filled the way the refresh jobs fill it. */
export async function registry() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(read("../../registry/schema.sql"));
  sqlite.exec(read("../sql/search.sql"));
  const env: Env = { DB: d1(sqlite) };
  const load = (feed: "grants" | "awards", country: string, rows: Row[], now = "2026-12-20T05:00:00.000Z") =>
    save(
      { query: async (sql: string) => sqlite.prepare(sql).all() },
      { feed, country, records: rows.map((row) => toRecord(feed, country, row, RATES)), snapshot: new Set(), now, rates: RATES },
    );
  const get = async (path: string, init?: RequestInit) => {
    const response = await fetchApi(env, path, init);
    return { status: response.status, headers: response.headers, body: (await response.json()) as any };
  };
  return { env, sqlite, load, get };
}

export const fetchApi = (env: Env, path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(worker.fetch(new Request(`https://whogotgrants.com${path}`, init) as never, env));

export const grant = (native: string, extra: Row = {}): Row => ({
  native,
  source: "ukri",
  funder: "UK Research and Innovation",
  title: `Call ${native}`,
  status: "open",
  closes_at: "2099-03-01",
  ...extra,
});

export const award = (native: string, extra: Row = {}): Row => ({
  native,
  source: "stotteregisteret",
  funder: "Enova SF",
  scheme: "Hydrogen i fartøy",
  recipient: "Havkraft AS",
  recipient_id: "912345678",
  recipient_country: "NO",
  amount: 1000,
  currency: "NOK",
  awarded_at: "2025-06-01",
  date_kind: "awarded",
  ...extra,
});
