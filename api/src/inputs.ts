import { z } from "zod";
import { MAX_PER_PAGE, MAX_ROWS } from "./config";

/**
 * The questions the API answers. The REST routes, the MCP tools and the
 * OpenAPI description are all made from these, so they can't disagree.
 */
const country = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, "Use a two-letter code such as NO, GB or US. Use EU for the European Union.")
  .describe("Whose money it is: a two-letter country code such as NO, GB or US, or EU for EU programmes.");
const text = (max: number) => z.string().trim().min(1).max(max);
const year = z.coerce.number().int().min(1900).max(2100);

const paging = {
  page: z.coerce.number().int().min(1).max(MAX_ROWS).default(1).describe("Page number, from 1."),
  per_page: z.coerce.number().int().min(1).max(MAX_PER_PAGE).default(20).describe(`Rows per page, at most ${MAX_PER_PAGE}.`),
};
const withinReach = (v: { page: number; per_page: number }) => v.page * v.per_page <= MAX_ROWS;
const tooDeep = { error: `A search returns at most ${MAX_ROWS} rows in all. Narrow it with more filters.`, path: ["page"] };

export const GRANT_STATUS = ["open", "forthcoming", "closed", "unknown"] as const;

export const APPLICANTS = ["company", "nonprofit", "public", "research", "person"] as const;
const schemeCode = text(100).describe("The source's own code for a call or programme, such as an EU topic id. Grants and awards of the same call share it.");

export const SearchGrants = z
  .strictObject({
    q: text(500).optional().describe("What the grant should be about, in any language. A few words or a full sentence."),
    country: country.optional(),
    funder: text(200).optional().describe("Part of the funder's name."),
    status: z
      .enum([...GRANT_STATUS, "any"])
      .default("open")
      .describe("open: takes applications now. forthcoming: opens later. unknown: the source doesn't say."),
    applicant: z
      .enum(APPLICANTS)
      .optional()
      .describe("Who applies. Leaves out grants that are only for others. Grants that don't say who can apply are kept, with applicants null."),
    scheme_code: schemeCode.optional(),
    closes_before: z.iso.date().optional().describe("Only grants with a deadline on or before this date, YYYY-MM-DD."),
    closes_after: z.iso.date().optional().describe("Only grants with a deadline on or after this date, YYYY-MM-DD."),
    ...paging,
  })
  .refine(withinReach, tooDeep);

export const GetGrant = z.strictObject({
  id: text(300).describe("The grant's id, as given by a grant search."),
});

export const SearchAwards = z
  .strictObject({
    recipient: text(200).optional().describe("Name of the organization that got the money, or its ref."),
    funder: text(200).optional().describe("Name of the organization that gave the money."),
    scheme: text(200).optional().describe("Name of the grant scheme or programme."),
    scheme_code: schemeCode.optional(),
    country: country.optional(),
    year_from: year.optional().describe("First award year to include."),
    year_to: year.optional().describe("Last award year to include."),
    min_amount_eur: z.coerce.number().min(0).optional().describe("Smallest amount, in euro."),
    sort: z.enum(["newest", "largest"]).default("newest").describe("largest compares the amounts in euro."),
    ...paging,
  })
  .refine((v) => v.recipient || v.funder || v.scheme || v.scheme_code || v.country, {
    error: "Give at least one of recipient, funder, scheme, scheme_code or country.",
  })
  .refine(withinReach, tooDeep);

export const GetRecipient = z.strictObject({
  recipient: text(300).describe("The organization's ref from an award search, such as NO:923609016, or its name."),
});

export const GetStatistics = z
  .strictObject({
    group_by: z
      .enum(["country", "funder", "year", "recipient"])
      .default("country")
      .describe("What each row of the answer stands for. recipient gives the organizations that got most."),
    country: country.optional(),
    funder: text(200).optional().describe("Name of one funder."),
    year_from: year.optional().describe("First award year to include."),
    year_to: year.optional().describe("Last award year to include."),
    limit: z.coerce.number().int().min(1).max(MAX_PER_PAGE).default(25).describe("Most rows to return."),
  })
  .refine((v) => v.group_by !== "recipient" || (!v.funder && !v.year_from && !v.year_to), {
    error: "Grouping by recipient covers all funders and years. For one funder or some years, search awards with sort=largest.",
    path: ["group_by"],
  });

export const GetCoverage = z.strictObject({});
