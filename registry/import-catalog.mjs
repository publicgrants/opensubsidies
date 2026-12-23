/**
 * One-off import of what the old OpenSubsidies catalog has and the refresh jobs
 * don't: who the funders are, and the EU calls that have closed. An award's
 * scheme_code then leads to the call it was won in.
 *
 *   node import-catalog.mjs <grants-sources folder>          check and report only
 *   node import-catalog.mjs <grants-sources folder> --load   also write to the database
 *
 * Safe to repeat. Rows that are already in the database are left alone, so
 * those from the refresh jobs always win. --load needs the same variables as run.mjs.
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import { TODAY, download, unzipMember } from "./lib.mjs";
import { d1, literal, statements } from "./store.mjs";

// GeoNames, CC BY 4.0: every place with more than 500 inhabitants.
const PLACES = "https://download.geonames.org/export/dump/cities500.zip";

function frontmatter(file) {
  const [, yaml] = fs.readFileSync(file, "utf8").split(/^---\s*$/m);
  return parse(yaml);
}

const folders = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []).filter((e) => e.isDirectory()).map((e) => e.name);

/** "Connecting Europe Facility (CEF)" to "Connecting Europe Facility". */
const plainName = (name) => name.replace(/\s*\([^()]*\)\s*$/, "").replace(/\s+/g, " ").trim() || name;

export function readFunders(root) {
  const funders = [];
  for (const country of folders(path.join(root, "sources")))
    for (const slug of folders(path.join(root, "sources", country))) {
      const file = path.join(root, "sources", country, slug, "source.md");
      if (!fs.existsSync(file)) continue;
      const f = frontmatter(file);
      if (f.state === "deprecated") continue; // merged into another funder or closed down
      funders.push({
        id: f.id,
        country,
        name: plainName(f.name),
        name_en: null,
        type: f.funder_type ?? null,
        city: f.location?.city ?? null,
        region: f.geography?.subdivision ?? null,
        lat: null,
        lng: null,
        website: f.url ?? null,
        fullName: f.name,
        cityCountry: f.location?.country ?? country,
      });
    }
  return funders;
}

/** The names that point to exactly one funder. An ambiguous name is left out. */
export function funderNames(funders) {
  const names = new Map();
  for (const f of funders)
    for (const name of new Set([f.name, f.fullName])) {
      const key = JSON.stringify([f.country, name]);
      names.set(key, [...(names.get(key) ?? []), f.id]);
    }
  const rows = [];
  for (const [key, ids] of names) {
    // EU programmes keep their name from one budget period to the next: the current one counts.
    const current = ids.filter((id) => !/\d{8}$/.test(id));
    const [id, ...others] = current.length ? current : ids;
    if (others.length) continue;
    const [country, name] = JSON.parse(key);
    rows.push({ country, name, funder_id: id });
  }
  return rows;
}

const LETTERS = { ø: "o", æ: "ae", å: "a", đ: "d", ł: "l", ß: "ss" };
const fold = (s) =>
  s.toLowerCase().replace(/[øæåđłß]/g, (c) => LETTERS[c]).normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Fills lat and lng from the city. A city that isn't found stays without a point. */
export async function locate(funders, lines) {
  const wanted = new Map();
  for (const f of funders) if (f.city) wanted.set(`${f.cityCountry}|${fold(f.city)}`, null);
  for await (const line of lines) {
    const [, name, ascii, others, lat, lng, , , country, , , , , , population] = line.split("\t");
    const own = [name, ascii];
    for (const n of new Set([...own, ...others.split(",")])) {
      const key = `${country}|${fold(n)}`;
      if (!wanted.has(key)) continue;
      // Of places with the same name: a place's own name before a nickname, then the largest.
      const rank = [own.includes(n) ? 1 : 0, Number(population)];
      const best = wanted.get(key);
      if (!best || rank[0] > best.rank[0] || (rank[0] === best.rank[0] && rank[1] > best.rank[1]))
        wanted.set(key, { rank, lat: Number(lat), lng: Number(lng) });
    }
  }
  for (const f of funders) {
    const place = f.city && wanted.get(`${f.cityCountry}|${fold(f.city)}`);
    if (place) [f.lat, f.lng] = [place.lat, place.lng];
  }
}

export function readClosedCalls(root, funders) {
  const names = new Map(funders.map((f) => [f.id, f.name]));
  const calls = new Map();
  for (const slug of folders(path.join(root, "sources/EU")))
    for (const grant of folders(path.join(root, "sources/EU", slug, "grants"))) {
      const g = frontmatter(path.join(root, "sources/EU", slug, "grants", grant, "grant.md"));
      if (!g.scheme_code || !g.closes_at || g.closes_at >= TODAY) continue; // open calls come from the refresh job
      if (!names.has(g.source)) throw new Error(`${g.id}: unknown funder ${g.source}`);
      const id = `EU/eu-portal/${g.scheme_code}`; // the same id as the refresh job gives it
      const opens = g.opens_at ?? null;
      const known = calls.get(id);
      if (known) {
        // The catalog has a page per round. The portal has one topic with several deadlines.
        if (opens && !(known.opens_at < opens)) known.opens_at = opens;
        if (g.closes_at > known.closes_at) known.closes_at = g.closes_at;
        continue;
      }
      calls.set(id, {
        id,
        country: "EU",
        source: "eu-portal",
        funder: names.get(g.source),
        funder_id: g.source,
        scheme_code: g.scheme_code,
        title: g.name,
        lang: "en",
        url: g.url,
        status: "closed",
        opens_at: opens,
        closes_at: g.closes_at,
        currency: "EUR",
        hash: "", // counts as changed if the refresh job finds the call again
        fetched_at: `${g.last_verified}T00:00:00.000Z`,
        seen_at: `${g.last_verified}T00:00:00.000Z`,
      });
    }
  return [...calls.values()];
}

const FUNDER = ["id", "country", "name", "name_en", "type", "city", "region", "lat", "lng", "website"];
const NAME = ["country", "name", "funder_id"];
const CALL = ["id", "country", "source", "funder", "funder_id", "scheme_code", "title", "lang", "url", "status",
  "opens_at", "closes_at", "currency", "hash", "fetched_at", "seen_at"];

export async function load(db, { funders, names, calls }) {
  const insert = async (table, columns, rows) => {
    const tuples = rows.map((r) => `(${columns.map((c) => literal(r[c])).join(",")})`);
    for (const sql of statements(`INSERT INTO ${table} (${columns.join(",")}) VALUES\n`, tuples, "\nON CONFLICT DO NOTHING"))
      await db.query(sql);
  };
  await insert("funders", FUNDER, funders);
  await insert("funder_names", NAME, names);
  await insert("grants", CALL, calls);
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { load: { type: "boolean", default: false } } });
  const [root] = positionals;
  if (!root || !fs.existsSync(path.join(root, "sources/EU"))) {
    console.error("Usage: node import-catalog.mjs <grants-sources folder> [--load]");
    process.exit(2);
  }
  let db = null;
  if (values.load) {
    const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, REGISTRY_DB_ID: database } = process.env;
    if (!token || !account || !database)
      throw new Error("--load needs CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and REGISTRY_DB_ID");
    db = d1({ account, database, token });
  }
  const funders = readFunders(root);
  const places = await download(PLACES, "places.zip");
  await locate(funders, readline.createInterface({ input: unzipMember(places, "cities500.txt"), crlfDelay: Infinity }));
  const names = funderNames(funders);
  const calls = readClosedCalls(root, funders);
  const cities = funders.filter((f) => f.city);
  console.log(`${funders.length} funders in ${new Set(funders.map((f) => f.country)).size} countries, ${names.length} names.`);
  console.log(`${cities.filter((f) => f.lat !== null).length} of ${cities.length} funders with a city have a map point.`);
  console.log(`${calls.length} closed EU calls.`);
  if (db) await load(db, { funders, names, calls });
  console.log(db ? "Written to the database." : "Test run: nothing was written to the database.");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
