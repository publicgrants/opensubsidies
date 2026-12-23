import type { z } from "zod";
import { answer, RequestError, SOURCE_COLUMNS, sourceOf, type SourceRow } from "./answer";
import { grantPage } from "./config";
import type { Env } from "./env";
import { deadlineNumber, embed } from "./embed";
import type { GetGrant, SearchGrants } from "./inputs";
import { Query, today } from "./sql";
import { tellingWords } from "./text";

interface GrantRow extends SourceRow {
  id: string;
  country: string;
  funder: string;
  title: string;
  lang: string | null;
  summary: string | null;
  description?: string | null;
  applicants: string | null;
  scheme_code: string | null;
  url: string | null;
  status_now: string;
  opens_at: string | null;
  closes_at: string | null;
  currency: string | null;
  min_amount: number | null;
  max_amount: number | null;
  budget: number | null;
  seen_at: string;
}

const COLUMNS = `g.id, g.country, g.funder, g.title, g.lang, g.summary, g.applicants, g.scheme_code, g.url, g.opens_at, g.closes_at,
  g.currency, g.min_amount, g.max_amount, g.budget, g.seen_at, ${SOURCE_COLUMNS}`;

/** The stored status is as old as the last refresh, so dates decide where there are any. */
const statusSql = (day: string) => `CASE
  WHEN substr(g.closes_at,1,10) < ${day} THEN 'closed'
  WHEN g.status = 'forthcoming' AND substr(g.opens_at,1,10) <= ${day} THEN 'open'
  ELSE g.status END`;

const SHORT_SUMMARY = 300;
const shorten = (text: string | null) =>
  text && text.length > SHORT_SUMMARY ? `${text.slice(0, SHORT_SUMMARY).replace(/\s+\S*$/, "")}…` : text;

const toGrant = (row: GrantRow) => ({
  id: row.id,
  title: row.title,
  funder: row.funder,
  country: row.country,
  status: row.status_now,
  opens_at: row.opens_at,
  closes_at: row.closes_at,
  currency: row.currency,
  min_amount: row.min_amount,
  max_amount: row.max_amount,
  budget: row.budget,
  applicants: row.applicants ? (JSON.parse(row.applicants) as string[]) : null,
  scheme_code: row.scheme_code,
  language: row.lang,
  summary: shorten(row.summary),
  funder_page: row.url,
  page: grantPage(row.id),
  source: sourceOf(row),
  last_checked: row.seen_at,
});

const CANDIDATES = 200;
const NEAREST = 50; // the most Vectorize returns with exact scores
const LEAST_SCORE = 0.4;
const LEAST_SHARE = 0.35;
const RANK_OFFSET = 10;

/**
 * The index always answers with its nearest grants, however far off, and how
 * high they score differs from search to search. So the last one shows what an
 * unrelated grant scores this time, and a match must be a third of the way from
 * there to the best. The site's own search has the same limits: change both.
 */
function nearEnough<T extends { score: number }>(nearest: T[]): T[] {
  const [best, last] = [nearest[0]?.score ?? 0, nearest.at(-1)?.score ?? 0];
  const least = Math.max(LEAST_SCORE, last + LEAST_SHARE * (best - last));
  return nearest.filter((m) => m.score >= least);
}

/** Ids by meaning, best first. Empty when the index is missing or down: keywords still work. */
async function nearest(env: Env, q: string, { country, status }: z.output<typeof SearchGrants>, now: Date): Promise<string[]> {
  if (!env.AI || !env.VECTORS) return [];
  try {
    const [vector] = await embed(env.AI, [q]);
    if (!vector) return [];
    // Thousands of old calls would otherwise crowd out the open ones.
    const current = status === "open" || status === "forthcoming";
    const filter = { ...(country && { country }), ...(current && { closes: { $gte: deadlineNumber(today(now)) } }) };
    const found = await env.VECTORS.query(vector, { topK: NEAREST, returnValues: true, ...(Object.keys(filter).length && { filter }) });
    const close = nearEnough(found.matches);
    const query = new Query();
    const rows = await query.all<{ vector_id: string; grant_id: string }>(
      env.DB,
      `SELECT vector_id, grant_id FROM grant_vectors WHERE vector_id IN ${query.bindList(close.map((m) => m.id))}`,
    );
    const byVector = new Map(rows.map((r) => [r.vector_id, r.grant_id]));
    return close.flatMap((m) => byVector.get(m.id) ?? []);
  } catch (error) {
    console.error("search by meaning failed", error);
    return [];
  }
}

/**
 * Ranked lists into one. A place near the top counts most, and being in
 * several lists adds up. `weight` is how much a list is trusted.
 */
export function fuse(...lists: { ids: string[]; weight: number }[]): string[] {
  const score = new Map<string, number>();
  for (const { ids, weight } of lists)
    ids.forEach((id, i) => score.set(id, (score.get(id) ?? 0) + weight / (RANK_OFFSET + i + 1)));
  return [...score].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

export async function searchGrants(env: Env, input: z.output<typeof SearchGrants>, now = new Date()) {
  const { q, page, per_page } = input;

  const filter = (query: Query) => {
    const day = query.bind(today(now));
    if (input.country) query.and(`g.country = ${query.bind(input.country)}`);
    if (input.funder) query.and(`instr(lower(g.funder), lower(${query.bind(input.funder)})) > 0`);
    if (input.status !== "any") query.and(`${statusSql(day)} = ${query.bind(input.status)}`);
    if (input.scheme_code) query.and(`g.scheme_code = ${query.bind(input.scheme_code)}`);
    if (input.applicant)
      query.and(`(g.applicants IS NULL OR EXISTS (SELECT 1 FROM json_each(g.applicants) WHERE value = ${query.bind(input.applicant)}))`);
    if (input.closes_after) query.and(`substr(g.closes_at,1,10) >= ${query.bind(input.closes_after)}`);
    if (input.closes_before) query.and(`substr(g.closes_at,1,10) <= ${query.bind(input.closes_before)}`);
    return day;
  };

  let ranked: string[] | null = null;
  if (q) {
    const withWords = async (join: "OR" | "AND") => {
      const match = tellingWords(q, join);
      if (!match) return [];
      const query = new Query();
      filter(query);
      query.and(`grants_fts MATCH ${query.bind(match)}`);
      const rows = await query.all<{ id: string }>(
        env.DB,
        `SELECT g.id FROM grants_fts JOIN grants g ON g.rowid = grants_fts.rowid ${query.whereSql}
         ORDER BY bm25(grants_fts, 4.0, 1.0, 1.0, 0.3) LIMIT ${CANDIDATES}`,
      );
      return rows.map((r) => r.id);
    };
    const [meaning, all, any] = await Promise.all([nearest(env, q, input, now), withWords("AND"), withWords("OR")]);
    // One word of several says little: "electric ferries" is not about electric cars.
    ranked = fuse({ ids: meaning, weight: 1 }, { ids: all, weight: 0.5 }, { ids: any, weight: 0.5 });
    if (!ranked.length) return answer([], { paging: { page, per_page, has_more: false }, notes: [NO_MATCH] });
  }

  const query = new Query();
  const day = filter(query);
  if (ranked) query.and(`g.id IN ${query.bindList(ranked)}`);
  const offset = (page - 1) * per_page;
  const rows = await query.all<GrantRow>(
    env.DB,
    `SELECT ${COLUMNS}, ${statusSql(day)} AS status_now
     FROM grants g LEFT JOIN sources s ON s.source = g.source ${query.whereSql}
     ORDER BY g.closes_at IS NULL, g.closes_at, g.id ${ranked ? "" : `LIMIT ${per_page + 1} OFFSET ${offset}`}`,
  );
  if (ranked) {
    const rank = new Map(ranked.map((id, i) => [id, i]));
    rows.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  }
  const shown = ranked ? rows.slice(offset, offset + per_page + 1) : rows;
  return answer(
    shown.slice(0, per_page).map(toGrant),
    { paging: { page, per_page, has_more: shown.length > per_page }, notes: shown.length ? [] : [NO_MATCH] },
  );
}

const NO_MATCH =
  "No grants matched. Fewer filters, other words or status=any may help. The coverage list shows which countries are included.";

const LONGEST_TEXT = 20_000;

async function awardsUnder(env: Env, country: string, code: string) {
  const query = new Query();
  const [sum] = await query.all<{ count: number }>(
    env.DB,
    `SELECT count(*) AS count, round(sum(amount_eur),2) AS amount_eur, min(award_year) AS first_year, max(award_year) AS last_year
     FROM awards WHERE scheme_code = ${query.bind(code)} AND country = ${query.bind(country)}`,
  );
  return sum?.count ? sum : null;
}

export async function getGrant(env: Env, { id }: z.output<typeof GetGrant>, now = new Date()) {
  const query = new Query();
  const day = query.bind(today(now));
  const [row] = await query.all<GrantRow>(
    env.DB,
    `SELECT ${COLUMNS}, g.description, ${statusSql(day)} AS status_now
     FROM grants g LEFT JOIN sources s ON s.source = g.source WHERE g.id = ${query.bind(id)}`,
  );
  if (!row) throw new RequestError(404, "not_found", `No grant has the id "${id}". Use the id exactly as a grant search gives it.`);
  const text = row.description ?? row.summary;
  const given = row.scheme_code ? await awardsUnder(env, row.country, row.scheme_code) : null;
  const notes = [];
  if (text && text.length > LONGEST_TEXT) notes.push("The description is cut. The funder's page has all of it.");
  if (given) notes.push(`awards counts what has been given under ${row.scheme_code}, which can cover several calls. Search awards with that scheme_code to see who got it.`);
  return answer({ ...toGrant(row), summary: row.summary, description: text?.slice(0, LONGEST_TEXT) ?? null, awards: given }, { notes });
}
