import type { z } from "zod";
import { answer, EURO_NOTE } from "./answer";
import { recipientPage } from "./config";
import type { Env } from "./env";
import { GRANT_STATUS, type GetStatistics } from "./inputs";
import { findNames } from "./names";
import { Query } from "./sql";

/** Rows kept per country in top_recipients. More than anyone can ask for. */
export const TOP_RECIPIENTS = 500;

const GROUPS = {
  country: { columns: "t.country", order: "amount_eur DESC" },
  funder: { columns: "t.funder, t.country", order: "amount_eur DESC" },
  year: { columns: "nullif(t.year,0) AS year", order: "year DESC" },
};

export async function getStatistics(env: Env, input: z.output<typeof GetStatistics>) {
  if (input.group_by === "recipient") return topRecipients(env, input.country, input.limit);

  const query = new Query();
  if (input.country) query.and(`t.country = ${query.bind(input.country)}`);
  if (input.funder) {
    const found = await findNames(env, "funder", input.funder, input.country);
    if (!found.length) return answer([], { notes: [`No funder fits "${input.funder}".`] });
    query.and(`t.funder IN ${query.bindList(found.map((f) => f.name))}`);
  }
  if (input.year_from) query.and(`t.year >= ${query.bind(input.year_from)}`);
  if (input.year_to) query.and(`t.year BETWEEN 1 AND ${query.bind(input.year_to)}`);

  const group = GROUPS[input.group_by];
  const rows = await query.all<{ currency: string | null }>(
    env.DB,
    `SELECT ${group.columns}, sum(t.awards) AS awards, round(sum(t.amount_eur),2) AS amount_eur, max(t.largest_eur) AS largest_award_eur,
       CASE WHEN min(t.currency) = max(t.currency) THEN t.currency END AS currency,
       CASE WHEN min(t.currency) = max(t.currency) THEN round(sum(t.amount),2) END AS amount
     FROM award_totals t ${query.whereSql} GROUP BY ${input.group_by === "funder" ? "t.funder, t.country" : `t.${input.group_by}`}
     ORDER BY ${group.order} LIMIT ${input.limit + 1}`,
  );
  if (!rows.length) return answer([], { notes: ["No awards fit. The coverage list shows which countries and years are included."] });
  const notes = [EURO_NOTE];
  if (rows.length > input.limit) notes.push(`Only the first ${input.limit} rows are shown.`);
  if (rows.some((r) => r.currency === null)) notes.push("amount and currency are null where the awards are in several currencies.");
  notes.push("Registers cover different years and kinds of support, so a larger total doesn't always mean that a country gives more.");
  return answer(rows.slice(0, input.limit), { notes });
}

async function topRecipients(env: Env, country: string | undefined, limit: number) {
  const query = new Query();
  const rows = await query.all<{ ref: string }>(
    env.DB,
    country
      ? `SELECT r.name, t.ref, r.country, r.type, t.awards, round(t.amount_eur,2) AS amount_eur, t.first_year, t.last_year
         FROM top_recipients t JOIN recipients r ON r.key = t.ref WHERE t.country = ${query.bind(country)} ORDER BY t.amount_eur DESC LIMIT ${limit}`
      : `SELECT name, key AS ref, country, type, awards, amount_eur, first_year, last_year FROM recipients ORDER BY amount_eur DESC LIMIT ${limit}`,
  );
  return answer(
    rows.map((r) => ({ ...r, page: recipientPage(r.ref) })),
    { notes: [EURO_NOTE, `Each row's country is where the recipient is. ${country ? `Amounts are what it got of ${country}'s money.` : "Amounts are from all countries in the registry."}`] },
  );
}

export async function getCoverage(env: Env) {
  const all = async <T>(sql: string) => (await env.DB.prepare(sql).all<T>()).results;
  const [grants, awards, runs, sources] = await Promise.all([
    all<{ country: string; status: (typeof GRANT_STATUS)[number]; n: number }>("SELECT country, status, count(*) AS n FROM grants GROUP BY 1, 2"),
    all<{ country: string; n: number; first: number | null; last: number | null }>(
      `SELECT country, sum(awards) AS n, min(nullif(year,0)) AS first, max(nullif(year,0)) AS last FROM award_totals GROUP BY 1`,
    ),
    all<{ country: string; feed: "grants" | "awards"; at: string }>("SELECT country, feed, max(finished_at) AS at FROM refresh_runs GROUP BY 1, 2"),
    all<{ name: string; url: string; license: string | null; license_url: string | null; countries: string }>(
      `SELECT s.name, s.url, s.license, s.license_url, group_concat(DISTINCT u.country) AS countries
       FROM sources s JOIN (SELECT DISTINCT country, source FROM grants UNION SELECT DISTINCT country, source FROM award_totals) u
       ON u.source = s.source GROUP BY s.source ORDER BY s.name`,
    ),
  ]);
  const countries = [...new Set([...grants, ...awards].map((r) => r.country))].sort().map((country) => {
    const given = awards.find((a) => a.country === country);
    const updated = (feed: string) => runs.find((r) => r.country === country && r.feed === feed)?.at ?? null;
    const byStatus = Object.fromEntries(
      GRANT_STATUS.map((status) => [status, grants.find((g) => g.country === country && g.status === status)?.n ?? 0]),
    );
    return {
      country,
      grants: { ...byStatus, last_refreshed: updated("grants") },
      awards: { count: given?.n ?? 0, first_year: given?.first ?? null, last_year: given?.last ?? null, last_refreshed: updated("awards") },
    };
  });
  return answer(
    { countries, sources: sources.map((s) => ({ ...s, countries: s.countries.split(",") })) },
    {
      notes: [
        "A country that isn't listed has no data here yet. That doesn't mean it gives no grants.",
        "Grants to private persons are left out.",
        "A source without a license has no published reuse terms that we know of. Check with the source before you republish its records.",
      ],
    },
  );
}
