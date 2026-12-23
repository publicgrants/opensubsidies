import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { save, toRecord } from "../store.mjs";

const SCHEMA = fs.readFileSync(new URL("../schema.sql", import.meta.url), "utf8");

function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(SCHEMA);
  const writes = [];
  return {
    writes,
    all: (sql) => sqlite.prepare(sql).all(),
    async query(sql) {
      assert.ok(Buffer.byteLength(sql) <= 100_000, "statement over D1's limit");
      if (!/^SELECT/.test(sql)) writes.push(sql);
      return sqlite.prepare(sql).all();
    },
  };
}

const grant = (n, extra) =>
  toRecord("grants", "GB", { native: `g${n}`, source: "ukri", funder: "UKRI", title: `Call ${n}`, status: "open", closes_at: "2027-03-01", ...extra });
const award = (n, extra) =>
  toRecord("awards", "SE", { native: `a${n}`, source: "swecris", funder: "Vinnova", recipient: `Bolag ${n} AB`, amount: 1000 + n, currency: "SEK", ...extra });
const range = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const run = (db, feed, country, records, day, source) =>
  save(db, { feed, country, records, snapshot: new Set(source ? [source] : []), now: `${day}T05:00:00.000Z` });

test("only new and changed awards are written", async () => {
  const db = database();
  const rows = range(1200, award);
  assert.equal((await run(db, "awards", "SE", rows, "2026-12-01", "swecris")).changed, 1200);
  db.writes.length = 0;
  const again = await run(db, "awards", "SE", [...rows.slice(1), award(0, { amount: 5 })], "2026-12-08", "swecris");
  assert.deepEqual(again, { known: 1200, changed: 1, gone: 0 });
  assert.equal(db.all("SELECT amount FROM awards WHERE id='SE/swecris/a0'")[0].amount, 5);
  assert.equal(db.writes.filter((s) => s.startsWith("INSERT INTO awards")).length, 1);
});

test("paging reads every known row", async () => {
  const db = database();
  await run(db, "awards", "SE", range(5001, award), "2026-12-01", "swecris");
  const again = await run(db, "awards", "SE", range(5001, award), "2026-12-08", "swecris");
  assert.deepEqual(again, { known: 5001, changed: 0, gone: 0 });
});

test("an award that left a full list is deleted, one outside a window is kept", async () => {
  const db = database();
  await run(db, "awards", "SE", range(30, award), "2026-12-01", "swecris");
  await run(db, "awards", "SE", range(10, award), "2026-12-02");
  assert.equal(db.all("SELECT count(*) n FROM awards")[0].n, 30);
  await run(db, "awards", "SE", range(29, award), "2026-12-08", "swecris");
  assert.equal(db.all("SELECT count(*) n FROM awards")[0].n, 29);
});

test("a source that suddenly shrinks stops the run before anything is written", async () => {
  const db = database();
  await run(db, "awards", "SE", range(100, award), "2026-12-01", "swecris");
  db.writes.length = 0;
  await assert.rejects(run(db, "awards", "SE", range(50, award), "2026-12-08", "swecris"), /50 of 100/);
  assert.equal(db.writes.length, 0);
});

test("grants close by date or by leaving the list, and can open again", async () => {
  const db = database();
  const status = () => Object.fromEntries(db.all("SELECT id, status FROM grants ORDER BY id").map((r) => [r.id.at(-1), r.status]));
  await run(db, "grants", "GB", [grant(1), grant(2), grant(3, { closes_at: "2026-12-05" })], "2026-12-01", "ukri");
  await run(db, "grants", "GB", [grant(1), grant(3, { closes_at: "2026-12-05" })], "2026-12-06", "ukri");
  assert.deepEqual(status(), { 1: "open", 2: "closed", 3: "closed" });
  await run(db, "grants", "GB", [grant(1), grant(2)], "2026-12-07", "ukri");
  assert.equal(status()[2], "open");
});

test("one country's run leaves the others alone, and quotes survive", async () => {
  const db = database();
  await run(db, "grants", "GB", [grant(1)], "2026-12-01", "ukri");
  const other = toRecord("grants", "US", { native: "1", source: "grants-gov", funder: "NIH", title: "Women's health; DROP TABLE grants;--", status: "open" });
  await run(db, "grants", "US", [other], "2026-12-02", "grants-gov");
  assert.equal(db.all("SELECT title FROM grants WHERE country='US'")[0].title, other.title);
  assert.equal(db.all("SELECT status FROM grants WHERE country='GB'")[0].status, "open");
  assert.deepEqual(db.all("SELECT source FROM sources ORDER BY 1").map((r) => r.source), ["grants-gov", "ukri"]);
  assert.equal(db.all("SELECT count(*) n FROM refresh_runs")[0].n, 2);
});

test("incomplete rows are refused", () => {
  assert.throws(() => award(1, { amount: null }), /missing amount/);
  assert.throws(() => grant(1, { source: "unknown" }), /sources\.mjs/);
});
