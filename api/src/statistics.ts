import type { z } from "zod";
import { answer } from "./answer";
import { recipientPage } from "./config";
import type { Env } from "./env";
import { GRANT_STATUS, type GetStatistics } from "./inputs";
import { findNames } from "./names";
import { Query } from "./sql";

/** Rows kept per country in top_recipients. More than anyone can ask for. */
export const TOP_RECIPIENTS = 500;

const GROUPS = {
  country: { columns: "t.country", by: "t.country", order: "awards DESC" },
  funder: { columns: "t.funder, t.country", by: "t.funder, t.country", order: "amount DESC" },
  year: { columns: "nullif(t.year,'') AS year, t.country", by: "t.year, t.country", order: "t.year DESC, amount DESC" },
};

export async function getStatistics(env: Env, input: z.output<typeof GetStatistics>) {
  if (input.group_by === "recipient") return topRecipients(env, input.country!, input.limit);

  const query = new Query();
  if (input.country) query.and(`t.country = ${query.bind(input.country)}`);
  if (input.funder) {
    const found = await findNames(env, "funder", input.funder, input.country);
    if (!found.length) return answer([], { notes: [`No funder fits "${input.funder}".`] });
    query.and(`t.funder IN ${query.bindList(found.map((f) => f.name))}`);
  }
  if (input.year_from) query.and(`t.year >= ${query.bind(String(input.year_from))}`);
  if (input.year_to) query.and(`t.year <= ${query.bind(String(input.year_to))} AND t.year <> ''`);

  const group = GROUPS[input.group_by];
  const rows = await query.all<Record<string, unknown>>(
    env.DB,
    `SELECT ${group.columns}, t.currency, sum(t.awards) AS awards, round(sum(t.amount),2) AS amount, max(t.largest) AS largest_award
     FROM award_totals t ${query.whereSql} GROUP BY ${group.by}, t.currency ORDER BY ${group.order} LIMIT ${input.limit + 1}`,
  );
  const notes = [CURRENCY_NOTE];
  if (rows.length > input.limit) notes.push(`Only the first ${input.limit} rows are shown.`);
  if (rows.length) notes.push("Registers cover different years and kinds of support, so a larger total doesn't always mean that a country gives more.");
  else notes.push("No awards fit. The coverage list shows which countries and years are included.");
  return answer(rows.slice(0, input.limit), { notes });
}

const CURRENCY_NOTE =
  "Amounts are in the currency shown. They are not converted, so rows in different currencies can't be added or compared.";

async function topRecipients(env: Env, country: string, limit: number) {
  const query = new Query();
  query.and(`country = ${query.bind(country)}`);
  const rows = await query.all<{ ref: string }>(
    env.DB,
    `SELECT name AS recipient, ref, country, currency, awards, round(amount,2) AS amount, largest AS largest_award
     FROM top_recipients ${query.whereSql} ORDER BY amount DESC LIMIT ${limit}`,
  );
  return answer(
    rows.map((r) => ({ ...r, page: recipientPage(r.ref) })),
    { notes: [CURRENCY_NOTE, "country is whose money it is, not where the recipient is."] },
  );
}

export async function getCoverage(env: Env) {
  const all = async <T>(sql: string) => (await env.DB.prepare(sql).all<T>()).results;
  const [grants, awards, runs, sources] = await Promise.all([
    all<{ country: string; status: (typeof GRANT_STATUS)[number]; n: number }>("SELECT country, status, count(*) AS n FROM grants GROUP BY 1, 2"),
    all<{ country: string; n: number; first: string | null; last: string | null }>(
      `SELECT country, sum(awards) AS n, min(nullif(year,'')) AS first, max(nullif(year,'')) AS last FROM award_totals GROUP BY 1`,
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
