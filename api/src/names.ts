import type { Env } from "./env";
import { companyNumbers } from "./refs";
import { Query } from "./sql";
import { allWords } from "./text";

export interface Name {
  name: string;
  /** Recipients: their key. Schemes: their funder. */
  ref: string;
  awards: number;
}
export const MOST_NAMES = 50;

/** Refs of the recipients with this company number. */
export async function refsByNumber(env: Env, text: string): Promise<string[]> {
  const numbers = companyNumbers(text);
  if (!numbers.length) return [];
  const query = new Query();
  const rows = await query.all<{ ref: string }>(
    env.DB,
    `SELECT DISTINCT ref FROM award_names WHERE award_names MATCH ${query.bind(`number : (${numbers.map((n) => `"${n}"`).join(" OR ")})`)}`,
  );
  return rows.map((r) => r.ref);
}

/** Names that have all the words, an exact name first. */
export async function findNames(env: Env, kind: "recipient" | "funder" | "scheme", text: string, country?: string): Promise<Name[]> {
  for (const match of [allWords(text), allWords(text, true)]) {
    if (!match) continue;
    const query = new Query();
    query.and(`award_names MATCH ${query.bind(`name : (${match})`)}`);
    query.and(`kind = ${query.bind(kind)}`);
    if (country) query.and(`country = ${query.bind(country)}`);
    const names = await query.all<Name>(
      env.DB,
      `SELECT name, ref, sum(awards) AS awards FROM award_names ${query.whereSql}
       GROUP BY ref, name ORDER BY lower(name) = lower(${query.bind(text)}) DESC, awards DESC LIMIT ${MOST_NAMES}`,
    );
    if (names.length) return names;
  }
  return [];
}
