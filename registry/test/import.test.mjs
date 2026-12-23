import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { funderNames, load, locate, readClosedCalls, readFunders } from "../import-catalog.mjs";
import { save, toRecord } from "../store.mjs";

function catalog(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  for (const [file, fields] of Object.entries(files)) {
    const full = path.join(root, "sources", file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, `---\n${fields.join("\n")}\n---\n\nText\n`);
  }
  return root;
}
const funder = (id, name, ...more) => [`id: ${id}`, `name: '${name}'`, "funder_type: government", "url: https://example.org", ...more];
const call = (code, opens, closes) => [
  "id: x", "name: 'Clean hydrogen'", "source: EU/HorizonEurope", "url: https://example.org/call", `scheme_code: ${code}`,
  `opens_at: ${opens}`, `closes_at: ${closes}`, "last_verified: 2026-05-28",
];
const HORIZON = { "EU/HorizonEurope/source.md": funder("EU/HorizonEurope", "Horizon Europe (HE)") };

test("a call with several rounds becomes one closed grant", (t) => {
  const root = catalog(t, {
    ...HORIZON,
    "EU/HorizonEurope/grants/a/grant.md": call("H-1", "2021-05-01", "2022-02-01"),
    "EU/HorizonEurope/grants/b/grant.md": call("H-1", "2020-05-01", "2021-02-01"),
    "EU/HorizonEurope/grants/c/grant.md": call("H-2", "2026-01-01", "2999-01-01"),
  });
  const calls = readClosedCalls(root, readFunders(root));
  assert.equal(calls.length, 1);
  const { id, funder, opens_at, closes_at, status } = calls[0];
  assert.deepEqual({ id, funder, opens_at, closes_at, status }, {
    id: "EU/eu-portal/H-1", funder: "Horizon Europe", opens_at: "2020-05-01", closes_at: "2022-02-01", status: "closed",
  });
});

test("names lead to one funder or to none", (t) => {
  const root = catalog(t, {
    "EU/Justice/source.md": funder("EU/Justice", "Justice Programme (JUST)"),
    "EU/Justice20142020/source.md": funder("EU/Justice20142020", "Justice Programme"),
    "NO/A/source.md": funder("NO/A", "Kulturfondet"),
    "NO/B/source.md": funder("NO/B", "Kulturfondet"),
    "NO/C/source.md": funder("NO/C", "Nedlagt", "state: deprecated"),
  });
  const names = funderNames(readFunders(root)).map((n) => [n.name, n.funder_id]);
  assert.deepEqual(names, [["Justice Programme", "EU/Justice"], ["Justice Programme (JUST)", "EU/Justice"]]);
});

test("a city gets the point of the right place", async (t) => {
  const root = catalog(t, {
    "NO/A/source.md": funder("NO/A", "A", "location:", "  city: TROMSØ", "  country: NO"),
    "NO/B/source.md": funder("NO/B", "B", "location:", "  city: Ukjent", "  country: NO"),
  });
  const funders = readFunders(root);
  const place = (name, others, lat, country, people) =>
    ["1", name, name, others, lat, "18.9", "P", "PPL", country, "", "", "", "", "", people].join("\t");
  await locate(funders, [
    place("Elsewhere", "Tromsø", "1", "NO", "9000000"),
    place("Tromsø", "", "2", "SE", "9000000"),
    place("Tromsø", "Tromso", "69.6", "NO", "41000"),
  ]);
  assert.deepEqual(funders.map((f) => f.lat), [69.6, null]);
});

test("the import never replaces a row from the refresh job, and the job can reopen a call", async (t) => {
  const root = catalog(t, {
    ...HORIZON,
    "EU/HorizonEurope/grants/a/grant.md": call("H-1", "2021-05-01", "2022-02-01"),
    "EU/HorizonEurope/grants/b/grant.md": call("H-2", "2021-05-01", "2022-02-01"),
  });
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(fs.readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const db = { query: async (sql) => sqlite.prepare(sql).all() };
  const job = (code, day) => save(db, {
    feed: "grants", country: "EU", snapshot: new Set(), now: `${day}T05:00:00.000Z`,
    records: [toRecord("grants", "EU", { native: code, source: "eu-portal", funder: "Horizon Europe", title: "From the job", status: "open", closes_at: "2999-01-01" })],
  });
  const status = () => sqlite.prepare("SELECT status FROM grants ORDER BY id").all().map((r) => r.status);

  await job("H-1", "2026-12-22");
  const funders = readFunders(root);
  const rows = { funders, names: funderNames(funders), calls: readClosedCalls(root, funders) };
  await load(db, rows);
  await load(db, rows);
  assert.deepEqual(status(), ["open", "closed"]);
  await job("H-2", "2026-12-23");
  assert.deepEqual(status(), ["open", "open"]);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM refresh_runs").get().n, 2);
});
