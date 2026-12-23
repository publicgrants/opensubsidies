import type { z } from "zod";
import { answer, RequestError, SOURCE_COLUMNS, sourceOf, type SourceRow } from "./answer";
import { recipientPage } from "./config";
import type { Env } from "./env";
import type { GetRecipient, SearchAwards } from "./inputs";
import { findNames, MOST_NAMES } from "./names";
import { NUMBERED_SQL, parseRef, REF_SQL, refCondition, type RecipientRef } from "./refs";
import { Query } from "./sql";

interface AwardRow extends SourceRow {
  id: string;
  country: string;
  funder: string;
  scheme: string | null;
  title: string | null;
  recipient: string;
  recipient_id: string | null;
  recipient_country: string | null;
  ref: string;
  amount: number;
  currency: string;
  awarded_at: string | null;
  date_kind: string;
  url: string | null;
  fetched_at: string;
}

const COLUMNS = `a.id, a.country, a.funder, a.scheme, a.title, a.recipient, a.recipient_id, a.recipient_country,
  ${REF_SQL} AS ref, a.amount, a.currency, a.awarded_at, a.date_kind, a.url, a.fetched_at, ${SOURCE_COLUMNS}`;
const FROM = "FROM awards a LEFT JOIN sources s ON s.source = a.source";

const toAward = (row: AwardRow) => ({
  id: row.id,
  recipient: { name: row.recipient, number: row.recipient_id, country: row.recipient_country, ref: row.ref, page: recipientPage(row.ref) },
  funder: row.funder,
  scheme: row.scheme,
  title: row.title,
  amount: row.amount,
  currency: row.currency,
  date: row.awarded_at,
  date_means: row.date_kind,
  country: row.country,
  source_page: row.url,
  source: sourceOf(row),
  last_changed: row.fetched_at,
});

/** People often have only the company number, and write it with other spaces and dashes than the register. */
async function refsByNumber(env: Env, text: string): Promise<string[]> {
  const number = text.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-Z]{0,3}\d{5,}[A-Z\d]{0,3}$/.test(number)) return [];
  const spellings = [text, number, number.replace(/^(\d{6})(\d{4})$/, "$1-$2")]; // the last is Swedish
  const query = new Query();
  const rows = await query.all<{ ref: string }>(
    env.DB,
    `SELECT DISTINCT ${REF_SQL} AS ref FROM awards WHERE recipient_id IN ${query.bindList(spellings)}`,
  );
  return rows.map((r) => r.ref);
}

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
    let refs = given ? [given] : (await refsByNumber(env, input.recipient)).map((ref) => parseRef(ref)!);
    if (!refs.length) refs = unique((await findNames(env, "recipient", input.recipient, country)).map((n) => n.ref)).map((ref) => parseRef(ref)!);
    if (!refs.length) return nothing(`recipient fits "${input.recipient}"`);
    query.and(anyRef(refs, query));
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
  if (input.year_from) query.and(`a.awarded_at >= ${query.bind(String(input.year_from))}`);
  if (input.year_to) query.and(`a.awarded_at < ${query.bind(String(input.year_to + 1))}`);
  if (input.min_amount !== undefined) query.and(`a.amount >= ${query.bind(input.min_amount)}`);

  const rows = await query.all<AwardRow>(
    env.DB,
    `SELECT ${COLUMNS} ${FROM} ${query.whereSql}
     ORDER BY ${input.sort === "largest" ? "a.amount DESC" : "a.awarded_at DESC"}, a.id
     LIMIT ${per_page + 1} OFFSET ${(page - 1) * per_page}`,
  );
  if (!rows.length) return nothing("award fits all the filters");
  const shown = rows.slice(0, per_page);
  if (input.sort === "largest" && new Set(shown.map((r) => r.currency)).size > 1)
    notes.push("The amounts are in different currencies and were compared as plain numbers.");
  if (shown.some((r) => r.date_kind !== "awarded")) notes.push(DATE_NOTE);
  return answer(shown.map(toAward), { paging: { page, per_page, has_more: rows.length > per_page }, notes });
}

const unique = <T>(values: T[]): T[] => [...new Set(values)];

/** D1 allows 100 values per statement, so many refs go in as lists. */
function anyRef(refs: RecipientRef[], query: Query): string {
  if (refs.length === 1) return refCondition(refs[0]!, query.bind);
  const numbered = refs.flatMap((r) => ("number" in r ? [r] : []));
  const named = refs.flatMap((r) => ("name" in r ? [r.name] : []));
  const parts: string[] = [];
  if (numbered.length)
    parts.push(
      `(a.recipient_id IN ${query.bindList(numbered.map((r) => r.number))} AND
        ${NUMBERED_SQL} IN ${query.bindList(numbered.map((r) => `${r.country}:${r.number}`))})`,
    );
  if (named.length) parts.push(`(a.recipient_id IS NULL AND a.recipient IN ${query.bindList(named)})`);
  return `(${parts.join(" OR ")})`;
}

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
    const all = unique(names.map((n) => n.ref));
    const only = [numbered, exact, all].find((refs) => refs.length === 1)?.[0];
    if (!only && !all.length) throw unknown();
    if (!only)
      return answer(
        {
          found: false as const,
          candidates: all.slice(0, 20).map((r) => {
            const same = names.filter((n) => n.ref === r);
            return { ref: r, name: same[0]!.name, awards: same.reduce((sum, n) => sum + n.awards, 0) };
          }),
        },
        { notes: ["The name fits several recipients. Ask again with one of these refs."] },
      );
    ref = parseRef(only)!;
  }

  const select = <T>(sql: (where: string) => string) => {
    const query = new Query();
    return query.all<T>(env.DB, sql(`WHERE ${refCondition(ref, query.bind)}`));
  };
  const [latest, years, funders] = await Promise.all([
    select<AwardRow>((where) => `SELECT ${COLUMNS} ${FROM} ${where} ORDER BY a.awarded_at DESC, a.amount DESC LIMIT ${LATEST}`),
    select<{ year: string | null; currency: string; awards: number; amount: number }>(
      (where) => `SELECT substr(a.awarded_at,1,4) AS year, a.currency, count(*) AS awards, round(sum(a.amount),2) AS amount
        FROM awards a ${where} GROUP BY 1, 2 ORDER BY 1 DESC`,
    ),
    select<{ funder: string; country: string; currency: string; awards: number; amount: number }>(
      (where) => `SELECT a.funder, a.country, a.currency, count(*) AS awards, round(sum(a.amount),2) AS amount
        FROM awards a ${where} GROUP BY 1, 2, 3 ORDER BY amount DESC LIMIT 25`,
    ),
  ]);
  const newest = latest[0];
  if (!newest) throw unknown();

  const totals = new Map<string, { currency: string; awards: number; amount: number }>();
  for (const y of years) {
    const total = totals.get(y.currency) ?? { currency: y.currency, awards: 0, amount: 0 };
    total.awards += y.awards;
    total.amount += y.amount;
    totals.set(y.currency, total);
  }
  for (const total of totals.values()) total.amount = Math.round(total.amount * 100) / 100;
  return answer(
    {
      found: true as const,
      name: newest.recipient,
      number: newest.recipient_id,
      country: newest.recipient_country,
      ref: newest.ref,
      page: recipientPage(newest.ref),
      totals: [...totals.values()],
      by_year: years,
      by_funder: funders,
      latest_awards: latest.map(toAward),
    },
    {
      notes: [
        "Totals cover the awards in this registry, which may not be every grant the organization has received.",
        ...(totals.size > 1 ? ["Currencies are kept apart and never added together."] : []),
      ],
    },
  );
}
