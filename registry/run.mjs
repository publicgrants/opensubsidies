/**
 * Refresh one country's grants or awards.
 *
 *   node run.mjs US grants                      fetch, check and report only
 *   node run.mjs US awards --load               also write to the database
 *   node run.mjs US awards --since 2008-01-01   read further back than usual
 *   node run.mjs US grants --out us.jsonl       also write the rows to a file
 *
 * --load needs CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and REGISTRY_DB_ID.
 */
import fs from "node:fs";
import { parseArgs } from "node:util";
import { daysAgo } from "./lib.mjs";
import { loadRates } from "./rates.mjs";
import { d1, save, toRecord } from "./store.mjs";

const COUNTRIES = ["NO", "SE", "GB", "EU", "US", "ES", "CA"];

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { load: { type: "boolean", default: false }, since: { type: "string" }, out: { type: "string" } },
});
const [country, feed] = positionals;
if (!COUNTRIES.includes(country) || !["grants", "awards"].includes(feed)) {
  console.error(`Usage: node run.mjs <${COUNTRIES.join("|")}> <grants|awards> [--since YYYY-MM-DD] [--load] [--out file]`);
  process.exit(2);
}
if (values.since && !/^\d{4}-\d{2}-\d{2}$/.test(values.since)) throw new Error("--since must be YYYY-MM-DD");

let db = null;
if (values.load) {
  const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, REGISTRY_DB_ID: database } = process.env;
  if (!token || !account || !database)
    throw new Error("--load needs CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and REGISTRY_DB_ID");
  db = d1({ account, database, token });
}

const job = (await import(`./countries/${country.toLowerCase()}.mjs`)).default[feed];
const since = values.since ?? (job.windowDays ? daysAgo(job.windowDays) : null);

const found = [];
for await (const row of job.run({ since })) found.push(row);
const rates = new Map();
if (feed === "awards")
  for (const currency of new Set(found.map((r) => r.currency)))
    if (currency !== "EUR") rates.set(currency, await loadRates(currency));

const records = new Map();
for (const row of found) {
  const record = toRecord(feed, country, row, rates);
  if (records.has(record.id)) throw new Error(`Two rows with the id ${record.id}`);
  records.set(record.id, record);
}
const rows = [...records.values()];

const report = [`## ${country} ${feed}`, "", `Fetched **${rows.length.toLocaleString("en")}** rows${since ? ` since ${since}` : ""}.`, "",
  `| Source | Rows | ${feed === "awards" ? "Sum | Newest" : "Open | Forthcoming"} |`, "| --- | ---: | ---: | ---: |"];
for (const [source, group] of Map.groupBy(rows, (r) => r.source)) {
  const cells = feed === "awards"
    ? [`${Math.round(group.reduce((s, r) => s + r.amount, 0) / 1e6).toLocaleString("en")} M ${group[0].currency}`,
      group.reduce((max, r) => ((r.awarded_at ?? "") > max ? r.awarded_at : max), "")]
    : ["open", "forthcoming"].map((s) => group.filter((r) => r.status === s).length);
  report.push(`| ${source} | ${group.length.toLocaleString("en")} | ${cells.join(" | ")} |`);
}

if (values.out) fs.writeFileSync(values.out, rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
if (rows.length < job.min) throw new Error(`Only ${rows.length} rows; expected at least ${job.min}. Nothing was written.`);

if (db) {
  // A window is not a full list, so nothing can be concluded from what it lacks.
  const snapshot = new Set(job.windowDays ? [] : rows.map((r) => r.source).filter((s) => s !== "fts"));
  const result = await save(db, { feed, country, records: rows, snapshot, rates, now: new Date().toISOString() });
  report.push("", `Database: ${result.known.toLocaleString("en")} rows before, ${result.changed.toLocaleString("en")} written, ` +
    `${result.gone.toLocaleString("en")} ${feed === "awards" ? "deleted" : "closed"}.`);
} else report.push("", "Test run: nothing was written to the database.");

console.log(report.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report.join("\n")}\n`);
