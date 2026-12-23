import type { z } from "zod";
import { answer, EURO_NOTE, RequestError, SOURCE_COLUMNS, sourceOf, type SourceRow } from "./answer";
import { recipientPage } from "./config";
import type { Env } from "./env";
import type { GetRecipient, SearchAwards } from "./inputs";
import { findNames, MOST_NAMES, refsByNumber } from "./names";
import { parseRef } from "./refs";
import { Query } from "./sql";

interface AwardRow extends SourceRow {
  id: string;
  country: string;
  funder: string;
  scheme: string | null;
  scheme_code: string | null;
  title: string | null;
  recipient: string;
  recipient_id: string | null;
  recipient_type: string;
  recipient_country: string | null;
  recipient_region: string | null;
  ref: string;
  amount: number;
  amount_eur: number | null;
  currency: string;
  awarded_at: string | null;
  date_kind: string;
  url: string | null;
  fetched_at: string;
}

const COLUMNS = `a.id, a.country, a.funder, a.scheme, a.scheme_code, a.title, a.recipient, a.recipient_id,
  a.recipient_type, a.recipient_country, a.recipient_region, a.recipient_key AS ref, a.amount, a.amount_eur, a.currency, a.awarded_at, a.date_kind, a.url, a.fetched_at, ${SOURCE_COLUMNS}`;
const FROM = "FROM awards a LEFT JOIN sources s ON s.source = a.source";

const toAward = (row: AwardRow) => ({
  id: row.id,
  recipient: {
    name: row.recipient,
    number: row.recipient_id,
    type: row.recipient_type,
    country: row.recipient_country,
    region: row.recipient_region,
    ref: row.ref,
    page: recipientPage(row.ref),
  },
  funder: row.funder,
  scheme: row.scheme,
  scheme_code: row.scheme_code,
  title: row.title,
  amount: row.amount,
  amount_eur: row.amount_eur,
  currency: row.currency,
  date: row.awarded_at,
  date_means: row.date_kind,
  country: row.country,
  source_page: row.url,
  source: sourceOf(row),
  last_changed: row.fetched_at,
});

const DATE_NOTE = "date_means says what the date is: the day of the award, the project start, or only a year.";

export async function searchAwards(env: Env, input: z.output<typeof SearchAwards>) {
  const { page, per_page, country } = input;
  const nothing = (what: string) =>
    answer([], {
      paging: { page, per_page, has_more: false },
      notes: [`No ${what}. Try fewer words, or the name in the original language. The coverage list shows which countries are included.`],
    });

  const query = new Query();
  const notes: string[] = [];
  if (country) query.and(`a.country = ${query.bind(country)}`);

  if (input.recipient) {
    const given = parseRef(input.recipient);
    let refs = given ? [given] : await refsByNumber(env, input.recipient);
    if (!refs.length) refs = unique((await findNames(env, "recipient", input.recipient, country)).map((n) => n.ref));
    if (!refs.length) return nothing(`recipient fits "${input.recipient}"`);
    query.and(`a.recipient_key IN ${query.bindList(refs)}`);
    if (refs.length > 1)
      notes.push(`The name fits ${refs.length === MOST_NAMES ? "at least " : ""}${refs.length} recipients. Use a recipient's ref to get one of them.`);
  }
  if (input.funder) {
    const names = unique((await findNames(env, "funder", input.funder, country)).map((n) => n.name));
    if (!names.length) return nothing(`funder fits "${input.funder}"`);
    query.and(`a.funder IN ${query.bindList(names)}`);
  }
  if (input.scheme) {
    const schemes = await findNames(env, "scheme", input.scheme, country);
    if (!schemes.length) return nothing(`scheme fits "${input.scheme}"`);
    // The index starts with the funder, so both are given.
    query.and(`a.funder IN ${query.bindList(unique(schemes.map((n) => n.ref)))}`);
    query.and(`a.scheme IN ${query.bindList(unique(schemes.map((n) => n.name)))}`);
  }
  if (input.scheme_code) query.and(`a.scheme_code = ${query.bind(input.scheme_code)}`);
  if (input.year_from) query.and(`a.awarded_at >= ${query.bind(String(input.year_from))}`);
  if (input.year_to) query.and(`a.awarded_at < ${query.bind(String(input.year_to + 1))}`);
  if (input.min_amount_eur !== undefined) query.and(`a.amount_eur >= ${query.bind(input.min_amount_eur)}`);

  const rows = await query.all<AwardRow>(
    env.DB,
    `SELECT ${COLUMNS} ${FROM} ${query.whereSql}
     ORDER BY ${input.sort === "largest" ? "a.amount_eur DESC" : "a.awarded_at DESC"}, a.id
     LIMIT ${per_page + 1} OFFSET ${(page - 1) * per_page}`,
  );
  if (!rows.length) return nothing("award fits all the filters");
  const shown = rows.slice(0, per_page);
  if (shown.some((r) => r.currency !== "EUR")) notes.push(EURO_NOTE);
  if (shown.some((r) => r.date_kind !== "awarded")) notes.push(DATE_NOTE);
  return answer(shown.map(toAward), { paging: { page, per_page, has_more: rows.length > per_page }, notes });
}

const unique = <T>(values: T[]): T[] => [...new Set(values)];

const LATEST = 20;

export async function getRecipient(env: Env, { recipient }: z.output<typeof GetRecipient>) {
  const unknown = () =>
    new RequestError(
      404,
      "not_found",
      `No recipient fits "${recipient}". Try fewer words of the name, or its company number. The coverage list shows which countries are included.`,
    );
  let ref = parseRef(recipient);
  if (!ref) {
    const numbered = await refsByNumber(env, recipient);
    const names = numbered.length === 1 ? [] : await findNames(env, "recipient", recipient);
    const exact = unique(names.filter((n) => n.name.toLowerCase() === recipient.toLowerCase()).map((n) => n.ref));
    const all = unique([...numbered, ...names.map((n) => n.ref)]);
    ref = [numbered, exact, all].find((refs) => refs.length === 1)?.[0] ?? null;
    if (!ref && !all.length) throw unknown();
    if (!ref) {
      const candidates = await total(env, all);
      return answer(
        { found: false as const, candidates: candidates.sort((a, b) => b.awards - a.awards).slice(0, 20).map(({ ref, name, country, awards, amount_eur }) => ({ ref, name, country, awards, amount_eur })) },
        { notes: ["The name fits several recipients. Ask again with one of these refs."] },
      );
    }
  }
  const [known] = await total(env, [ref]);
  if (!known) throw unknown();

  const select = <T>(sql: (where: string) => string) => {
    const query = new Query();
    return query.all<T>(env.DB, sql(`WHERE a.recipient_key = ${query.bind(ref)}`));
  };
  const sums = `count(*) AS awards, round(sum(a.amount),2) AS amount, round(sum(a.amount_eur),2) AS amount_eur`;
  const [latest, currencies, years, funders] = await Promise.all([
    select<AwardRow>((where) => `SELECT ${COLUMNS} ${FROM} ${where} ORDER BY a.award_year DESC, a.awarded_at DESC, a.amount DESC LIMIT ${LATEST}`),
    select((where) => `SELECT a.currency, ${sums} FROM awards a ${where} GROUP BY 1 ORDER BY amount_eur DESC`),
    select((where) => `SELECT a.award_year AS year, count(*) AS awards, round(sum(a.amount_eur),2) AS amount_eur FROM awards a ${where} GROUP BY 1 ORDER BY 1 DESC`),
    select((where) => `SELECT a.funder, a.country, a.currency, ${sums} FROM awards a ${where} GROUP BY 1, 2, 3 ORDER BY amount_eur DESC LIMIT 25`),
  ]);
  return answer(
    {
      found: true as const,
      ...known,
      page: recipientPage(ref),
      by_currency: currencies,
      by_year: years,
      by_funder: funders,
      latest_awards: latest.map(toAward),
    },
    { notes: ["Totals cover the awards in this registry, which may not be every grant the organization has received.", EURO_NOTE] },
  );
}

interface Recipient {
  ref: string;
  name: string;
  country: string | null;
  type: string;
  region: string | null;
  awards: number;
  amount_eur: number | null;
  first_year: number | null;
  last_year: number | null;
}

const total = (env: Env, refs: string[]): Promise<Recipient[]> => {
  const query = new Query();
  return query.all(
    env.DB,
    `SELECT key AS ref, name, country, type, region, awards, amount_eur, first_year, last_year
     FROM recipients WHERE key IN ${query.bindList(refs)}`,
  );
};
