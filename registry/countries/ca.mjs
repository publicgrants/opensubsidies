/**
 * Canada.
 * Grants: the federal Business Benefits Finder's published program list. It has
 * no deadlines and is updated about once a year.
 * Awards: federal grants and contributions to for-profit organizations.
 */
import fs from "node:fs";
import { parse } from "csv-parse";
import { amount, download, getJson, isoDate, prose, requireColumns, sheetRows, shortHash, slug, text } from "../lib.mjs";

const CKAN = "https://open.canada.ca/data/en/api/3/action";
const FINDER = "4e75337e-70d0-4ed7-92d1-3b85192ec6b1";
const AWARDS = "https://open.canada.ca/data/dataset/432527ab-7aac-45b5-81d6-7597107a7013/resource/1d15a62f-5656-49ad-8c88-f40ce689d831/download/grants.csv";

// The list also covers advice, loans and tax credits, without a type column.
const MONEY = /\b(grants?|funding|non-repayable|contributions?|subsid(y|ies)|rebates?|wage support|financial (support|assistance))\b/i;
const NOT_GRANT = /\b(loans?|tax credits?|venture capital|equity)\b/i;

async function* grants() {
  const { result } = await getJson(`${CKAN}/package_show?id=${FINDER}`);
  const latest = result.resources
    .filter((r) => /xlsx/i.test(r.format) && r.last_modified)
    .sort((a, b) => a.last_modified.localeCompare(b.last_modified))
    .at(-1);
  if (!latest) throw new Error("Business Benefits Finder: no spreadsheet found");
  console.log(`Business Benefits Finder file from ${latest.last_modified.slice(0, 10)}`);
  const seen = new Set();
  let checked = false;
  for await (const r of sheetRows(await download(latest.url, "bbf.xlsx"))) {
    if (!checked) requireColumns(r, ["Title - English", "Organization - English", "Long Description - English"], "BBF");
    checked = true;
    const title = text(r["Title - English"]);
    const short = text(r["Short Description - English"]) ?? "";
    const about = prose(r["Long Description - English"]);
    const funder = text(r["Organization - English"]);
    if (!title || title === "Titre - Anglais" || !funder) continue;
    if (!MONEY.test(`${title} ${short} ${about.summary}`) || NOT_GRANT.test(`${title} ${short}`)) continue;
    const native = `${slug(title).slice(0, 60)}-${shortHash(title, funder).slice(0, 6)}`;
    if (seen.has(native)) continue;
    seen.add(native);
    yield {
      native,
      source: "business-benefits-finder",
      funder: funder.replace(/^Government of Canada, /, ""),
      title,
      lang: "en",
      ...about,
      applicants: ["company"], // the finder lists programs for businesses only
      url: text(r["Organization URL - English"]),
      status: "unknown",
      opens_at: null,
      closes_at: null,
      currency: "CAD",
      min_amount: null,
      max_amount: null,
      budget: null,
    };
  }
}

/**
 * One row per agreement, with its latest total. Every amendment is a new row,
 * and many departments give it a new reference number too, so rows are matched
 * on the agreement number and the recipient. The key is the first row's
 * reference, which stays the same when an amendment arrives.
 */
export function currentAgreements(rows) {
  const n = (r) => Number(r.amendment_number) || 0;
  const name = (r) => (r.recipient_legal_name ?? "").split("|")[0].toLowerCase().replace(/[^\p{L}\d]/gu, "");
  const agreements = Map.groupBy(rows, (r) =>
    r.agreement_number?.trim() ? `${r.owner_org}|${r.agreement_number.trim()}|${name(r)}` : `${r.owner_org}#${r.ref_number}`);
  const result = new Map();
  for (const group of agreements.values()) {
    group.sort((a, b) => n(a) - n(b) || (a.amendment_date ?? "").localeCompare(b.amendment_date ?? "") ||
      a.ref_number.localeCompare(b.ref_number));
    // Without amendments, different amounts are separate parts of one agreement, and equal ones are repeats.
    const parts = n(group.at(-1)) > 0 ? [group] : [...Map.groupBy(group, (r) => Number(r.agreement_value)).values()];
    for (const part of parts) {
      let key = `${part[0].owner_org}-${part[0].ref_number}`;
      // A few departments reuse a reference number for another recipient.
      for (let i = 2; result.has(key); i++) key = `${part[0].owner_org}-${part[0].ref_number}-${i}`;
      result.set(key, { key, row: part.at(-1) });
    }
  }
  return [...result.values()];
}

async function* awards() {
  // The whole file is 2.5 GB. The search API is no alternative: it gives 1,000 rows at a time.
  const file = await download(AWARDS, "awards.csv");
  const csv = parse({ columns: true, bom: true, relax_quotes: true, relax_column_count: true });
  const rows = [];
  let checked = false;
  for await (const r of fs.createReadStream(file).pipe(csv)) {
    if (!checked)
      requireColumns(r, ["ref_number", "amendment_number", "amendment_date", "agreement_number", "recipient_type",
        "agreement_type", "agreement_value", "recipient_legal_name", "owner_org"], "Canada grants and contributions");
    checked = true;
    if (r.recipient_type !== "F" || !["G", "C"].includes(r.agreement_type)) continue; // F = for-profit
    const { ref_number, amendment_number, amendment_date, agreement_number, recipient_legal_name,
      recipient_business_number, recipient_country, prog_name_en, agreement_title_en, agreement_value,
      agreement_start_date, owner_org, owner_org_title } = r;
    rows.push({ ref_number, amendment_number, amendment_date, agreement_number, recipient_legal_name,
      recipient_business_number, recipient_country, prog_name_en, agreement_title_en, agreement_value,
      agreement_start_date, owner_org, owner_org_title });
  }
  for (const { key, row: r } of currentAgreements(rows)) {
    const value = amount(r.agreement_value);
    const recipient = text(r.recipient_legal_name?.split("|")[0]);
    if (!value || !recipient || /^batch report/i.test(recipient)) continue; // a sum of many small awards
    yield {
      native: key,
      source: "proactive-disclosure",
      funder: text(r.owner_org_title?.split("|")[0]),
      scheme: text(r.prog_name_en),
      title: text(r.agreement_title_en, 300),
      recipient,
      recipient_id: r.recipient_business_number || null,
      recipient_country: r.recipient_country || null,
      amount: value,
      currency: "CAD",
      awarded_at: isoDate(r.agreement_start_date),
      date_kind: "start",
      url: `https://search.open.canada.ca/grants/record/${encodeURIComponent(`${r.owner_org},${r.ref_number},current`)}`,
    };
  }
}

export default {
  grants: { run: grants, min: 200 },
  awards: { run: awards, min: 100_000 },
};
