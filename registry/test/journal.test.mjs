import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { compare, describe, history, learnedPace, recall, record, windowStart } from "../journal.mjs";

const rows = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: `x${i}`, source: "swecris", scheme: "A", amount: 1000, ...extra }));
const good = (stats, extra) => ({ outcome: "ok", typical: 1, accepted: 0, started_at: "2026-12-01T01:10:00Z", stats, hosts: {}, ...extra });
const normal = Array.from({ length: 4 }, () => good(describe(rows(1000))));
const problems = (r, past = normal, windowed = false) => compare(describe(r), past, { windowed }).problems;

test("a run like the earlier ones passes", () => {
  assert.deepEqual(compare(describe(rows(950)), normal, { windowed: false }), { problems: [], notes: [] });
});

test("a source that quietly changed is caught", () => {
  assert.match(problems(rows(400))[0], /400 rows, normally 1,000/);
  assert.match(problems(rows(1000, { scheme: null }))[0], /scheme is filled in on 0%/);
  assert.match(problems(rows(1000, { amount: 1 }))[0], /a typical amount is 1, normally 1,000/);
  assert.match(problems(rows(1000, { source: "other" }))[0], /swecris: no rows/);
});

test("a window may shrink with the season", () => {
  assert.deepEqual(problems(rows(400), normal, true), []);
  assert.equal(problems(rows(100), normal, true).length, 1);
});

test("nothing counts as normal before three good runs", () => {
  assert.deepEqual(problems(rows(10), normal.slice(0, 2)), []);
  const oneTime = normal.map((r) => ({ ...r, typical: 0 }));
  assert.deepEqual(problems(rows(10), oneTime), []);
});

test("an accepted change becomes the new normal", () => {
  const accepted = good(describe(rows(400)), { accepted: 1 });
  assert.deepEqual(problems(rows(400), [accepted, ...normal]), []);
  const later = [good(describe(rows(410))), good(describe(rows(405))), accepted, ...normal];
  assert.match(problems(rows(150), later)[0], /normally 405/);
});

test("the pace slows down after trouble and recovers in calm", () => {
  const run = (delay, trouble, outcome = "ok") => ({ outcome, hosts: { "a.es": { calls: 500, trouble, delay } } });
  assert.deepEqual(learnedPace([]), {});
  assert.deepEqual(learnedPace([run(0, 1)]), { "a.es": 0 });
  assert.deepEqual(learnedPace([run(0, 5)]), { "a.es": 250 });
  assert.deepEqual(learnedPace([run(0, 1, "failed")]), { "a.es": 250 });
  assert.deepEqual(learnedPace([run(2000, 9)]), { "a.es": 2000 });
  assert.deepEqual(learnedPace(Array(4).fill(run(500, 0))), { "a.es": 500 });
  assert.deepEqual(learnedPace(Array(5).fill(run(500, 0))), { "a.es": 250 });
  assert.deepEqual(learnedPace(Array(5).fill(run(250, 0))), { "a.es": 0 });
});

test("a window reaches back over missed runs", () => {
  const failed = good({}, { outcome: "failed", started_at: "2026-12-20T01:10:00Z" });
  const worked = good({}, { started_at: "2026-10-01T01:10:00Z" });
  assert.equal(windowStart(90, [], "2026-12-23"), "2026-09-24");
  assert.equal(windowStart(90, [failed, worked], "2026-12-23"), "2026-07-03");
  assert.equal(windowStart(90, [good({}, { started_at: "2020-01-01T00:00:00Z" })], "2026-12-23"), "2023-12-24");
});

test("a failure is compared with earlier ones", () => {
  const fail = (day, error) => ({ outcome: "failed", started_at: `${day}T01:10:00Z`, error });
  const past = [fail("2026-12-19", "HTTP 500 from https://a.se/1"), good({}, { started_at: "2026-12-12T01:10:00Z" }), fail("2026-12-05", "HTTP 500 from https://a.se/2")];
  assert.deepEqual(recall("HTTP 500 from https://a.se/3", past), [
    "This is failure number 2 in a row.",
    "It last worked on 2026-12-12.",
    "The same error came on 2026-12-05, and the job worked again afterwards.",
  ]);
  assert.deepEqual(recall("x", []), ["No earlier run of this job has worked."]);
});

test("the logbook reads back what it wrote", async () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(fs.readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const db = { query: async (sql) => sqlite.prepare(sql).all() };
  const run = { country: "ES", feed: "awards", seconds: 60, typical: true, accepted: false };
  await record(db, { ...run, started_at: "2026-12-01T01:10:00Z", outcome: "ok", stats: describe(rows(20)), hosts: { "a.es": { calls: 1, trouble: 0, delay: 0 } } });
  await record(db, { ...run, started_at: "2026-12-08T01:10:00Z", outcome: "failed", error: "It's broken" });
  const past = await history(db, "ES", "awards");
  assert.deepEqual(past.map((r) => [r.outcome, r.error]), [["failed", "It's broken"], ["ok", null]]);
  assert.equal(past[1].stats.swecris.rows, 20);
  assert.deepEqual(await history(db, "ES", "grants"), []);
});
