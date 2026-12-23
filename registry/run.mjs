/**
 * Refresh one country's grants or awards.
 *
 *   node run.mjs US grants                      fetch, check and report only
 *   node run.mjs US awards --load               also write to the database
 *   node run.mjs US awards --since 2008-01-01   read further back than usual
 *   node run.mjs US grants --out us.jsonl       also write the rows to a file
 *   node run.mjs US grants --load --accept      write although the data looks unusual
 *
 * --load needs CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and REGISTRY_DB_ID.
 * Loads learn from each other through the logbook: see journal.mjs.
 */
import fs from "node:fs";
import { parseArgs } from "node:util";
import * as journal from "./journal.mjs";
import { TODAY, hosts, setPace } from "./lib.mjs";
import { isPerson } from "./persons.mjs";
import { loadRates } from "./rates.mjs";
import { d1, save, toRecord } from "./store.mjs";

const COUNTRIES = ["NO", "SE", "GB", "EU", "US", "ES", "CA"];

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    load: { type: "boolean", default: false },
    accept: { type: "boolean", default: false },
    since: { type: "string" },
    out: { type: "string" },
  },
});
const [country, feed] = positionals;
if (!COUNTRIES.includes(country) || !["grants", "awards"].includes(feed)) {
  console.error(`Usage: node run.mjs <${COUNTRIES.join("|")}> <grants|awards> [--since YYYY-MM-DD] [--load] [--accept] [--out file]`);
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

const started = new Date();
const run = { country, feed, started_at: started.toISOString(), typical: !values.since, accepted: values.accept, notes: [] };
const report = [`## ${country} ${feed}`, ""];
let past = [];

async function refresh() {
  const job = (await import(`./countries/${country.toLowerCase()}.mjs`)).default[feed];
  if (db) past = await journal.history(db, country, feed);
  const pace = journal.learnedPace(past);
  setPace(pace);
  const since = values.since ?? (job.windowDays ? journal.windowStart(job.windowDays, past, TODAY) : null);
  run.since = since;

  const found = [];
  for await (const row of job.run({ since })) found.push(row);
  const rates = new Map();
  if (feed === "awards")
    for (const currency of new Set(found.map((r) => r.currency)))
      if (currency !== "EUR") rates.set(currency, await loadRates(currency));

  const records = new Map();
  let persons = 0;
  for (const row of found) {
    const record = toRecord(feed, country, row, rates);
    if (records.has(record.id)) throw new Error(`Two rows with the id ${record.id}`);
    if (feed === "awards" && isPerson(record)) persons++;
    else records.set(record.id, record);
  }
  const rows = [...records.values()];

  report.push(`Fetched **${rows.length.toLocaleString("en")}** rows${since ? ` since ${since}` : ""}.`, "",
    `| Source | Rows | ${feed === "awards" ? "Sum | Newest" : "Open | Forthcoming"} |`, "| --- | ---: | ---: | ---: |");
  for (const [source, group] of Map.groupBy(rows, (r) => r.source)) {
    const cells = feed === "awards"
      ? [`${Math.round(group.reduce((s, r) => s + r.amount, 0) / 1e6).toLocaleString("en")} M ${group[0].currency}`,
        group.reduce((max, r) => ((r.awarded_at ?? "") > max ? r.awarded_at : max), "")]
      : ["open", "forthcoming"].map((s) => group.filter((r) => r.status === s).length);
    report.push(`| ${source} | ${group.length.toLocaleString("en")} | ${cells.join(" | ")} |`);
  }
  report.push("");
  if (persons) report.push(`Left out ${persons.toLocaleString("en")} awards to people, or to businesses that may be one person.`, "");
  if (values.out) fs.writeFileSync(values.out, rows.map((r) => `${JSON.stringify(r)}\n`).join(""));

  run.stats = journal.describe(rows);
  const { problems, notes } = journal.compare(run.stats, past, { windowed: Boolean(job.windowDays) });
  for (const [host, delay] of Object.entries(pace)) if (delay) notes.push(`${host}: ${delay} ms between requests, after earlier trouble`);
  run.notes = values.accept ? [...problems, ...notes] : notes;
  for (const note of run.notes) report.push(`- ${note}`);
  if (rows.length < job.min) problems.unshift(`only ${rows.length} rows, expected at least ${job.min}`);
  if (problems.length && !values.accept)
    throw new Error(`The data looks wrong, so nothing was written: ${problems.join("; ")}`);

  if (!db) return report.push("", "Test run: nothing was written to the database.");
  // A window is not a full list, so nothing can be concluded from what it lacks.
  const snapshot = new Set(job.windowDays ? [] : rows.map((r) => r.source).filter((s) => !journal.OPTIONAL_SOURCES.has(s)));
  const result = await save(db, { feed, country, records: rows, snapshot, rates, accept: values.accept, now: new Date().toISOString() });
  report.push("", `Database: ${result.known.toLocaleString("en")} rows before, ${result.changed.toLocaleString("en")} written, ` +
    `${result.gone.toLocaleString("en")} ${feed === "awards" ? "deleted" : "closed"}.`);
}

try {
  await refresh();
  run.outcome = "ok";
} catch (err) {
  run.outcome = "failed";
  run.error = err.message;
  console.error(err);
  report.push("", "**Failed:**", "", "```", err.message.replaceAll("`", "'").slice(0, 2000), "```", "", ...(db ? journal.recall(err.message, past) : []));
  process.exitCode = 1;
}
if (db) {
  run.seconds = Math.round((Date.now() - started) / 1000);
  run.hosts = hosts;
  // The logbook must not turn a good load into a failed one.
  await journal.record(db, run).catch((err) => report.push("", `The logbook could not be written: ${err.message}`));
}
console.log(report.join("\n"));
for (const file of [process.env.GITHUB_STEP_SUMMARY, process.env.REPORT_FILE])
  if (file) fs.appendFileSync(file, `${report.join("\n")}\n`);
