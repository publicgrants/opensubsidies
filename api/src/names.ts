import type { Env } from "./env";
import { Query } from "./sql";
import { allWords } from "./text";

export interface Name {
  name: string;
  /** Recipients: their ref. Schemes: their funder. */
  ref: string;
  awards: number;
}
export const MOST_NAMES = 50;

/** Names that have all the words, an exact name first. */
export async function findNames(env: Env, kind: "recipient" | "funder" | "scheme", text: string, country?: string): Promise<Name[]> {
  for (const match of [allWords(text), allWords(text, true)]) {
    if (!match) continue;
    const query = new Query();
    query.and(`award_names MATCH ${query.bind(match)}`);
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
