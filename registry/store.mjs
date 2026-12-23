/**
 * Writes a run's rows to the database.
 *
 * Only new and changed rows are written, because D1 bills per written row. A
 * source that always returns its full list also tells us what is gone: such
 * grants are marked closed, such awards (withdrawn or registered again under a
 * new number) are deleted. Both stop with an error when the list has shrunk so
 * much that the source, not the world, must be broken.
 */
import { shortHash } from "./lib.mjs";
import { SOURCES } from "./sources.mjs";

const COLUMNS = {
  grants: ["id", "country", "source", "funder", "title", "summary", "url", "status", "opens_at", "closes_at",
    "currency", "min_amount", "max_amount", "budget"],
  awards: ["id", "country", "source", "funder", "scheme", "title", "recipient", "recipient_id",
    "recipient_country", "amount", "currency", "awarded_at", "date_kind", "url"],
};
const REQUIRED = {
  grants: ["id", "funder", "title", "status"],
  awards: ["id", "funder", "recipient", "amount", "currency"],
};
const MAX_SHRINK = 0.2;
const MAX_STATEMENT = 90_000; // D1 refuses statements over 100 KB

/** Completes a country module's row and checks it. */
export function toRecord(feed, country, row) {
  const { native, ...rest } = row;
  const record = { ...rest, country, id: `${country}/${row.source}/${native}` };
  if (feed === "awards") record.date_kind ??= "awarded";
  for (const c of COLUMNS[feed]) record[c] ??= null;
  const missing = REQUIRED[feed].filter((c) => record[c] === null);
  if (!native) missing.push("native id");
  if (!SOURCES.some((s) => s.source === row.source)) missing.push("an entry in sources.mjs");
  if (missing.length) throw new Error(`${record.id}: missing ${missing.join(", ")}`);
  record.hash = shortHash(COLUMNS[feed].map((c) => record[c]));
  return record;
}

const literal = (v) =>
  v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replaceAll("\0", "").replaceAll("'", "''")}'`;

/** Joins items into statements that stay under D1's size limit. */
function* statements(head, items, tail) {
  let batch = [];
  let size = 0;
  for (const item of items) {
    const bytes = Buffer.byteLength(item) + 2;
    if (batch.length && size + bytes > MAX_STATEMENT) {
      yield head + batch.join(",\n") + tail;
      batch = [];
      size = 0;
    }
    batch.push(item);
    size += bytes;
  }
  if (batch.length) yield head + batch.join(",\n") + tail;
}

async function existing(db, feed, country) {
  const known = new Map();
  for (let last = ""; ; ) {
    const status = feed === "grants" ? "status" : "NULL AS status";
    const rows = await db.query(
      `SELECT id, source, hash, ${status} FROM ${feed} WHERE id > ${literal(last)} AND id < ${literal(`${country}0`)}
       AND country = ${literal(country)} ORDER BY id LIMIT 5000`.replace(/\s+/g, " "),
    );
    for (const r of rows) known.set(r.id, r);
    if (rows.length < 5000) return known;
    last = rows.at(-1).id;
  }
}

/**
 * @param db        { query(sql) → rows }
 * @param snapshot  sources that returned their full list in this run
 */
export async function save(db, { feed, country, records, snapshot, now }) {
  const known = await existing(db, feed, country);
  const fresh = new Set(records.map((r) => r.id));
  const gone = [...known.values()].filter(
    (r) => snapshot.has(r.source) && !fresh.has(r.id) && r.status !== "closed",
  );
  for (const source of snapshot) {
    const before = [...known.values()].filter((r) => r.source === source && r.status !== "closed").length;
    const lost = gone.filter((r) => r.source === source).length;
    // Calls do close in groups, so small lists and grants get more room.
    const limit = feed === "grants" ? 0.5 : MAX_SHRINK;
    if (before >= 20 && lost > before * limit)
      throw new Error(`${country} ${source}: ${lost} of ${before} known rows are missing from the source. Nothing was written.`);
  }

  const changed = records.filter((r) => known.get(r.id)?.hash !== r.hash);
  const stamps = feed === "grants" ? ["fetched_at", "seen_at"] : ["fetched_at"];
  const columns = [...COLUMNS[feed], "hash", ...stamps];
  const tuples = changed.map(
    (r) => `(${[...COLUMNS[feed].map((c) => literal(r[c])), literal(r.hash), ...stamps.map(() => literal(now))].join(",")})`,
  );
  const update = columns.filter((c) => c !== "id").map((c) => `${c}=excluded.${c}`).join(",");
  for (const sql of statements(
    `INSERT INTO ${feed} (${columns.join(",")}) VALUES\n`, tuples, `\nON CONFLICT(id) DO UPDATE SET ${update}`,
  )) await db.query(sql);

  const ids = gone.map((r) => literal(r.id));
  if (feed === "awards") {
    for (const sql of statements("DELETE FROM awards WHERE id IN (", ids, ")")) await db.query(sql);
  } else {
    // An empty hash makes the row count as changed if the call opens again.
    for (const sql of statements("UPDATE grants SET status='closed', hash='' WHERE id IN (", ids, ")")) await db.query(sql);
    await db.query(
      `UPDATE grants SET status='closed', hash='' WHERE country=${literal(country)} AND status<>'closed' AND closes_at<${literal(now.slice(0, 10))}`,
    );
    await db.query(`UPDATE grants SET seen_at=${literal(now)} WHERE country=${literal(country)} AND status<>'closed'`);
  }
  const used = SOURCES.filter((s) => records.some((r) => r.source === s.source));
  for (const sql of statements(
    "INSERT INTO sources (source,name,url,license,license_url,bulk) VALUES\n",
    used.map((s) => `(${[s.source, s.name, s.url, s.license, s.license_url, s.bulk].map(literal).join(",")})`),
    "\nON CONFLICT(source) DO UPDATE SET name=excluded.name,url=excluded.url,license=excluded.license,license_url=excluded.license_url,bulk=excluded.bulk",
  )) await db.query(sql);
  await db.query(
    `INSERT INTO refresh_runs (country,feed,finished_at,fetched,changed) VALUES (${[country, feed, now, records.length, changed.length].map(literal).join(",")})`,
  );
  return { known: known.size, changed: changed.length, gone: gone.length };
}

/** Cloudflare D1 over its REST API. */
export function d1({ account, database, token }) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}/query`;
  return {
    async query(sql) {
      for (let attempt = 1; ; attempt++) {
        let error;
        try {
          const res = await fetch(url, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ sql }),
            signal: AbortSignal.timeout(120_000),
          });
          const body = await res.json().catch(() => ({}));
          if (res.ok && body.success) return body.result.at(-1)?.results ?? [];
          error = new Error(`D1 answered ${res.status}: ${JSON.stringify(body.errors ?? body).slice(0, 500)}`);
          if (res.status < 500 && res.status !== 429) throw Object.assign(error, { final: true });
        } catch (err) {
          if (err.final) throw err;
          error = err;
        }
        // Every statement can be repeated safely, so a dropped request is retried.
        if (attempt === 5) throw error;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      }
    },
  };
}
