import type { z } from "zod";
import type { Answer } from "./answer";
import { getRecipient, searchAwards } from "./awards";
import type { Env } from "./env";
import { getGrant, searchGrants } from "./grants";
import * as inputs from "./inputs";
import { getCoverage, getStatistics } from "./statistics";

export interface Question<S extends z.ZodType = z.ZodType> {
  /** Name of the MCP tool. */
  tool: string;
  title: string;
  description: string;
  /** REST address. `{name}` takes the rest of the path. */
  path: string;
  example: string;
  /** What `data` holds in the answer. */
  returns: string;
  input: S;
  run(env: Env, input: z.output<S>): Promise<Answer<unknown>>;
}

const question = <S extends z.ZodType>(q: Question<S>) => q as unknown as Question;

/** Everything the API can answer, each once as a REST address and once as an MCP tool. */
export const QUESTIONS: Question[] = [
  question({
    tool: "search_grants",
    title: "Search grants",
    description:
      "Search public grant schemes and calls that organizations can apply for. Finds grants by meaning and by words, in any language, with filters for country, funder, who can apply, status and deadline. Returns open grants unless another status is given.",
    path: "/api/v1/grants",
    example: "/api/v1/grants?q=battery+recycling&country=EU",
    returns:
      "A list of grants, best match first, or nearest deadline first when q is left out. Each has id, title, funder, country, status, opens_at, closes_at, currency, min_amount, max_amount, budget, applicants, scheme_code, language, a short summary, funder_page (where to apply), page, source and last_checked.",
    input: inputs.SearchGrants,
    run: searchGrants,
  }),
  question({
    tool: "get_grant",
    title: "Get one grant",
    description: "Get everything the registry has about one grant: full description, who can apply, amounts, dates, status, the funder's own page, and how much has been given under it before.",
    path: "/api/v1/grants/{id}",
    example: "/api/v1/grants/{id from a search}",
    returns:
      "One grant, with the same fields as in a search, the full summary and description, and awards: the number and total of awards under the same scheme_code, or null.",
    input: inputs.GetGrant,
    run: getGrant,
  }),
  question({
    tool: "search_awards",
    title: "Search awarded grants",
    description:
      "Find grants that have been paid or promised to organizations: who got the money, from which funder and scheme, how much and when. Needs a recipient, funder, scheme, scheme_code or country.",
    path: "/api/v1/awards",
    example: "/api/v1/awards?country=NO&year_from=2026&sort=largest",
    returns:
      "A list of awards. Each has id, recipient (name, number, type, country, region, ref, page), funder, scheme, scheme_code, title, amount, currency, amount_eur, date, date_means, country, source_page, source and last_changed.",
    input: inputs.SearchAwards,
    run: searchAwards,
  }),
  question({
    tool: "get_recipient",
    title: "Get one recipient",
    description:
      "Get what one organization has received: totals in euro, per year, per funder and per currency, and its latest awards. Takes a ref or a name. When a name fits several organizations, returns the candidates.",
    path: "/api/v1/recipients/{recipient}",
    example: "/api/v1/recipients/NO:923609016",
    returns:
      "When found is true: ref, name, country, type, region, awards, amount_eur, first_year, last_year, page, by_currency, by_year, by_funder and latest_awards. When found is false: candidates, each with a ref to ask with.",
    input: inputs.GetRecipient,
    run: getRecipient,
  }),
  question({
    tool: "get_statistics",
    title: "Get award statistics",
    description:
      "Get the number of awards and their total amount, grouped by country, funder, year or recipient. Totals are in euro, and in the original currency where there is only one.",
    path: "/api/v1/statistics",
    example: "/api/v1/statistics?group_by=funder&country=GB",
    returns:
      "A list of rows with the group, awards, amount_eur, largest_award_eur, currency and amount. Recipient rows have name, ref, country, type, awards, amount_eur, first_year, last_year and page.",
    input: inputs.GetStatistics,
    run: getStatistics,
  }),
  question({
    tool: "get_coverage",
    title: "Get coverage",
    description: "List the countries, years and sources in the registry, when each was last refreshed, and the license of each source.",
    path: "/api/v1/coverage",
    example: "/api/v1/coverage",
    returns:
      "countries, each with its number of grants by status, its number of awards, the years they cover and the last refresh. sources, each with url, license and countries.",
    input: inputs.GetCoverage,
    run: (env) => getCoverage(env),
  }),
];
