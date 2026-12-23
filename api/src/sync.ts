import { deadlineNumber, embed } from "./embed";
import type { Env } from "./env";
import { TOP_RECIPIENTS } from "./statistics";

/**
 * Runs every ten minutes. Rebuilds a country's award summaries when the
 * registry has loaded new awards, and adds new and changed grants to the
 * vector index. The registry jobs don't have to know about either.
 */
export async function sync(env: Env): Promise<void> {
  const due = await env.DB.prepare(
    `SELECT r.country, max(r.finished_at) AS finished_at FROM refresh_runs r
     LEFT JOIN summary_runs s ON s.country = r.country
     WHERE r.feed = 'awards' GROUP BY r.country HAVING max(r.finished_at) > ifnull(max(s.finished_at), '')`,
  ).all<{ country: string; finished_at: string }>();
  for (const run of due.results) {
    try {
      await summarize(env.DB, run.country, run.finished_at);
    } catch (error) {
      // The other countries still get theirs. This one is tried again next time.
      console.error(`summaries for ${run.country} failed`, error);
    }
  }
  await indexGrants(env);
}

/** One batch is one transaction, so readers see the old summaries or the new ones, never a mix. */
export async function summarize(db: D1Database, country: string, finishedAt: string): Promise<void> {
  const statements = [
    "DELETE FROM award_totals WHERE country = ?1",
    `INSERT INTO award_totals (country, source, funder, year, currency, awards, amount, amount_eur, largest_eur)
     SELECT country, source, funder, ifnull(award_year,0), currency, count(*), sum(amount), sum(amount_eur), max(amount_eur)
     FROM awards WHERE country = ?1 GROUP BY 1, 2, 3, 4, 5`,
    "DELETE FROM top_recipients WHERE country = ?1",
    `INSERT INTO top_recipients (country, ref, awards, amount_eur, first_year, last_year)
     SELECT country, recipient_key, count(*), sum(amount_eur) AS total, min(award_year), max(award_year)
     FROM awards WHERE country = ?1 GROUP BY recipient_key HAVING total IS NOT NULL ORDER BY total DESC LIMIT ${TOP_RECIPIENTS}`,
    "DELETE FROM award_names WHERE country = ?1",
    `INSERT INTO award_names (name, number, kind, country, ref, awards)
     SELECT recipient, CASE WHEN recipient_key LIKE 'name:%' THEN NULL ELSE substr(recipient_key,4) END, 'recipient', country, recipient_key, count(*)
     FROM awards WHERE country = ?1 GROUP BY recipient, recipient_key`,
    `INSERT INTO award_names (name, kind, country, ref, awards)
     SELECT funder, 'funder', country, funder, count(*) FROM awards WHERE country = ?1 GROUP BY funder`,
    `INSERT INTO award_names (name, kind, country, ref, awards)
     SELECT scheme, 'scheme', country, funder, count(*) FROM awards WHERE country = ?1 AND scheme IS NOT NULL GROUP BY funder, scheme`,
  ].map((sql) => db.prepare(sql).bind(country));
  statements.push(db.prepare("INSERT OR REPLACE INTO summary_runs (country, finished_at) VALUES (?1, ?2)").bind(country, finishedAt));
  await db.batch(statements);
}

const PER_RUN = 1000;
const PER_CALL = 20; // the model limits the text in one call
const TEXT_LENGTH = 2000;

export async function indexGrants(env: Env): Promise<number> {
  const { AI, VECTORS } = env;
  if (!AI || !VECTORS) return 0;
  // The ids are picked first, so that the long texts of all grants aren't read and sorted to find a few.
  const { results: pending } = await env.DB.prepare(
    `SELECT id, country, funder, title, substr(ifnull(description, summary), 1, ${TEXT_LENGTH}) AS text, closes_at, fetched_at
     FROM grants WHERE id IN (
       SELECT g.id FROM grants g LEFT JOIN grant_vectors v ON v.grant_id = g.id
       WHERE v.fetched_at IS NOT g.fetched_at
       ORDER BY g.status = 'closed', g.id LIMIT ${PER_RUN}
     )`,
  ).all<{ id: string; country: string; funder: string; title: string; text: string | null; closes_at: string | null; fetched_at: string }>();

  for (let i = 0; i < pending.length; i += PER_CALL) {
    const batch = pending.slice(i, i + PER_CALL);
    const vectors = await embed(AI, batch.map((g) => `${g.title}\n${g.funder}\n${g.text ?? ""}`.slice(0, TEXT_LENGTH)));
    if (vectors.length !== batch.length) throw new Error(`Asked for ${batch.length} embeddings, got ${vectors.length}`);
    const ids = await Promise.all(batch.map((g) => vectorId(g.id)));
    await VECTORS.upsert(batch.map((g, n) => ({ id: ids[n]!, values: vectors[n]!, metadata: { country: g.country, closes: deadlineNumber(g.closes_at) } })));
    // Noted only after the index has them, so a failed run is picked up by the next.
    await env.DB.prepare(
      `INSERT OR REPLACE INTO grant_vectors (grant_id, vector_id, fetched_at)
       SELECT value ->> 0, value ->> 1, value ->> 2 FROM json_each(?1)`,
    )
      .bind(JSON.stringify(batch.map((g, n) => [g.id, ids[n], g.fetched_at])))
      .run();
  }
  return pending.length;
}

/** Vector ids may be 64 bytes at most, and grant ids can be longer. */
async function vectorId(id: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
  return [...new Uint8Array(hash)].slice(0, 20).map((b) => b.toString(16).padStart(2, "0")).join("");
}
