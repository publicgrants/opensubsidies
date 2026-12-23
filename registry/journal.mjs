/**
 * The logbook. Every load writes a row to `run_log`, also when it fails, and
 * the next run starts by reading them. It learns three things:
 *
 * - what the source's data normally looks like, so that a run stops when the
 *   source has quietly changed, before good data is overwritten;
 * - how fast each server can be asked, slower after trouble and faster again
 *   after a calm period;
 * - when the job last worked, so that a window reaches back over missed runs.
 *
 * What the numbers can't tell is written down by hand in lessons/.
 */
import { literal } from "./store.mjs";

/** Not in every run by nature: their absence means nothing. */
export const OPTIONAL_SOURCES = new Set(["fts"]);

const ENOUGH = 3; // good runs needed before anything counts as normal
const MEMORY = 10; // good runs that decide what is normal
const MAX_CATCH_UP_DAYS = 3 * 365;
const PACE = { step: 250, max: 2000, trouble: 3, calmRuns: 5 }; // milliseconds between requests

const median = (numbers) => {
  const s = [...numbers].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const percent = (x) => `${Math.round(x * 100)}%`;
const number = (x) => Math.round(x).toLocaleString("en");

/** How the rows look: per source the number, the typical amount and how often each column is filled in. */
export function describe(rows) {
  const stats = {};
  for (const [source, group] of Map.groupBy(rows, (r) => r.source)) {
    const columns = Object.keys(group[0]).filter((c) => !["id", "country", "source", "hash"].includes(c));
    stats[source] = {
      rows: group.length,
      amount: group[0].amount === undefined ? null : median(group.map((r) => r.amount)),
      filled: Object.fromEntries(columns.map((c) => [c, Math.round(1000 * group.filter((r) => r[c] !== null).length / group.length) / 1000])),
    };
  }
  return stats;
}

/** The job's earlier runs, newest first. */
export async function history(db, country, feed) {
  const rows = await db.query(
    `SELECT started_at, outcome, typical, accepted, error, stats, hosts FROM run_log
     WHERE country=${literal(country)} AND feed=${literal(feed)} ORDER BY started_at DESC LIMIT 60`.replace(/\s+/g, " "),
  );
  return rows.map((r) => ({ ...r, stats: JSON.parse(r.stats ?? "{}"), hosts: JSON.parse(r.hosts ?? "{}") }));
}

/** The good runs that show what is normal. An accepted change is where normal starts anew. */
function normalRuns(past) {
  const good = past.filter((r) => r.outcome === "ok" && r.typical);
  const restart = good.findIndex((r) => r.accepted);
  return (restart < 0 ? good : good.slice(0, restart + 1)).slice(0, MEMORY);
}

/**
 * Compares a run with what is normal.
 * @returns problems, which must stop the run, and notes, which are worth a look
 */
export function compare(stats, past, { windowed }) {
  const normal = normalRuns(past);
  const problems = [];
  const notes = [];
  for (const source of new Set(normal.flatMap((r) => Object.keys(r.stats)))) {
    const seen = normal.map((r) => r.stats[source]).filter(Boolean);
    if (seen.length < ENOUGH) continue;
    const now = stats[source];
    const usual = median(seen.map((s) => s.rows));
    if (!now) {
      if (!OPTIONAL_SOURCES.has(source) && usual >= 20) problems.push(`${source}: no rows, normally ${number(usual)}`);
      continue;
    }
    // A recent window goes up and down with the seasons, a full list doesn't.
    if (usual >= 50 && now.rows < usual * (windowed ? 0.2 : 0.5))
      problems.push(`${source}: ${number(now.rows)} rows, normally ${number(usual)}`);
    else if (usual >= 50 && now.rows > usual * 1.5) notes.push(`${source}: ${number(now.rows)} rows, normally ${number(usual)}`);
    if (now.rows < 20) continue;
    for (const [column, share] of Object.entries(now.filled)) {
      const before = seen.map((s) => s.filled[column]).filter((v) => v !== undefined);
      if (before.length < ENOUGH) continue;
      const expected = median(before);
      const line = `${source}: ${column} is filled in on ${percent(share)} of the rows, normally ${percent(expected)}`;
      if (expected >= 0.5 && share < expected / 2) problems.push(line);
      else if (Math.abs(share - expected) > 0.2) notes.push(line);
    }
    const amounts = seen.map((s) => s.amount).filter(Boolean);
    if (now.rows >= 50 && now.amount && amounts.length >= ENOUGH) {
      const expected = median(amounts);
      if (now.amount > expected * 10 || now.amount < expected / 10)
        problems.push(`${source}: a typical amount is ${number(now.amount)}, normally ${number(expected)}`);
    }
  }
  return { problems, notes };
}

/** Milliseconds to leave between two requests to each server, from how the last runs went. */
export function learnedPace(past) {
  const pace = {};
  for (const host of Object.keys(past[0]?.hosts ?? {})) {
    const runs = past.map((r) => r.hosts[host] && { ...r.hosts[host], failed: r.outcome === "failed" }).filter(Boolean);
    const { delay, trouble, failed } = runs[0];
    const calm = runs.slice(0, PACE.calmRuns);
    if (trouble >= PACE.trouble || (failed && trouble)) pace[host] = Math.min(PACE.max, Math.max(PACE.step, delay * 2));
    else if (calm.length === PACE.calmRuns && calm.every((r) => r.delay === delay && r.trouble < PACE.trouble))
      pace[host] = delay / 2 < PACE.step ? 0 : delay / 2;
    else pace[host] = delay;
  }
  return pace;
}

/** The start of the window, counted from the last run that worked, so missed runs leave no gap. */
export function windowStart(windowDays, past, today) {
  const day = (iso, back) => new Date(Date.parse(iso) - back * 86_400_000).toISOString().slice(0, 10);
  const last = past.find((r) => r.outcome === "ok" && r.typical)?.started_at.slice(0, 10) ?? today;
  const start = day(last, windowDays);
  const limit = day(today, MAX_CATCH_UP_DAYS);
  return start > limit ? start : limit;
}

/** The same error with other numbers and addresses in it is still the same error. */
const kind = (error) => String(error).replace(/https?:\S+/g, "").replace(/[\d.,-]+/g, "#").slice(0, 200);

/** What the logbook knows about a failure: how long it has lasted and whether it has been seen before. */
export function recall(error, past) {
  const lines = [];
  const lastGood = past.findIndex((r) => r.outcome === "ok");
  const inARow = (lastGood < 0 ? past.length : lastGood) + 1;
  if (inARow > 1) lines.push(`This is failure number ${inARow} in a row.`);
  lines.push(lastGood < 0 ? "No earlier run of this job has worked." : `It last worked on ${past[lastGood].started_at.slice(0, 10)}.`);
  const earlier = lastGood < 0 ? [] : past.slice(lastGood).filter((r) => r.outcome === "failed" && kind(r.error) === kind(error));
  if (earlier.length)
    lines.push(`The same error came on ${earlier.slice(0, 5).map((r) => r.started_at.slice(0, 10)).join(", ")}, and the job worked again afterwards.`);
  return lines;
}

export async function record(db, run) {
  const values = [run.country, run.feed, run.started_at, run.seconds, run.outcome, run.typical ? 1 : 0, run.accepted ? 1 : 0,
    run.since ?? null, run.error ? String(run.error).slice(0, 1000) : null, JSON.stringify(run.stats ?? {}),
    JSON.stringify(run.hosts ?? {}), JSON.stringify(run.notes ?? [])];
  await db.query(
    `INSERT INTO run_log (country,feed,started_at,seconds,outcome,typical,accepted,since,error,stats,hosts,notes)
VALUES (${values.map(literal).join(",")}) ON CONFLICT DO NOTHING`,
  );
}
