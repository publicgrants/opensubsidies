/**
 * United Kingdom.
 * Grants: the government's Find a Grant service and UKRI's funding finder
 * (which includes Innovate UK competitions).
 * Awards: Innovate UK's list of funded projects, companies only. The UK subsidy
 * database would add more, but refuses automated downloads.
 */
import { amount, download, getText, isoDate, paragraphs, prose, requireColumns, sheetRows, slug, statusFromDates, text } from "../lib.mjs";

const FIND = "https://www.find-government-grants.service.gov.uk";
const UKRI = "https://www.ukri.org/opportunity/";
const PROJECTS = "https://www.ukri.org/publications/innovate-uk-funded-projects-since-2004/";

const UKRI_NAME = "UK Research and Innovation";

/** Joint calls list up to nine funders. The umbrella body leads when it is one of them. */
export function leadFunder(html) {
  const all = text(html)?.replace(/ ,/g, ",") ?? UKRI_NAME;
  const linked = [...(html ?? "").matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map((m) => text(m[1]));
  if (!linked.length || all === linked[0]) return { funder: all, all: null };
  return { funder: all.includes(UKRI_NAME) ? UKRI_NAME : linked[0], all };
}

export function ukriOpportunities(html) {
  const rows = [];
  for (const block of html.split(/<div id="post-\d+"/).slice(1)) {
    const link = block.match(/href="(https:\/\/www\.ukri\.org\/opportunity\/([^"/]+)\/)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    const field = (label) =>
      block.match(new RegExp(`<dt[^>]*>\\s*${label}:\\s*</dt>\\s*<dd[^>]*>([\\s\\S]*?)</dd>`))?.[1] ?? null;
    const date = (label) => isoDate(field(label)?.match(/datetime="([^"]+)"/)?.[1]);
    const status = text(field("Opportunity status"))?.toLowerCase();
    const closes = date("Closing date");
    const { funder, all } = leadFunder(field("Funders"));
    const about = block.match(/<div class="entry-content">([\s\S]*?)<\/div>/)?.[1];
    rows.push({
      native: link[2],
      source: "ukri",
      funder,
      title: text(link[3]),
      lang: "en",
      summary: text(about, 600),
      description: paragraphs(all ? `${about ?? ""}<p>Funders: ${all}.</p>` : about),
      url: link[1],
      status: status === "upcoming" ? "forthcoming" : statusFromDates(date("Opening date"), closes),
      opens_at: date("Opening date"),
      closes_at: closes,
      currency: "GBP",
      min_amount: null,
      max_amount: amount(text(field("(?:Maximum award|Award range)"))?.match(/£([\d,]+)\s*$/)?.[1] ?? ""),
      budget: amount(text(field("Total fund"))?.match(/£([\d,]+)/)?.[1] ?? ""),
    });
  }
  return rows;
}

const APPLICANTS = {
  "Private Sector": ["company"], "Public Sector": ["public"], "Local authority": ["public"],
  "Non-profit": ["nonprofit"], "Personal / Individual": ["person"],
};

async function* grants() {
  const titles = new Set();
  const key = (title) => slug(title.replace(/\s*\((grant|fellowship)\)\s*$/i, ""));
  const first = await getText(UKRI);
  const pages = Math.max(1, ...[...first.matchAll(/opportunity\/page\/(\d+)/g)].map((m) => Number(m[1])));
  for (let page = 1; page <= pages; page++) {
    const rows = ukriOpportunities(page === 1 ? first : await getText(`${UKRI}page/${page}/`));
    if (!rows.length) throw new Error(`UKRI: no opportunities found on page ${page}`);
    for (const row of rows) {
      if (row.status === "closed") continue;
      titles.add(key(row.title));
      yield row;
    }
  }

  const html = await getText(`${FIND}/grants?skip=0&limit=1000&page=1`);
  const data = JSON.parse(html.match(/__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? "null");
  const { searchResult, totalGrants } = data?.props.pageProps ?? {};
  if (!searchResult || searchResult.length < totalGrants)
    throw new Error(`Find a Grant: read ${searchResult?.length ?? 0} of ${totalGrants ?? "?"} grants`);
  for (const g of searchResult) {
    const opens = isoDate(g.grantApplicationOpenDate);
    const closes = isoDate(g.grantApplicationCloseDate);
    const status = statusFromDates(opens, closes);
    // UKRI's own page is the original of the calls that are listed in both.
    if (status === "closed" || titles.has(key(g.grantName))) continue;
    yield {
      native: g.label,
      source: "find-a-grant",
      funder: text(g.grantFunder),
      title: text(g.grantName),
      lang: "en",
      ...prose(g.grantShortDescription),
      applicants: (g.grantApplicantType ?? []).flatMap((t) => APPLICANTS[t] ?? []),
      url: `${FIND}/grants/${g.label}`,
      status,
      opens_at: opens,
      closes_at: closes,
      currency: "GBP",
      min_amount: amount(g.grantMinimumAward),
      max_amount: amount(g.grantMaximumAward),
      budget: amount(g.grantTotalAwardAmount),
    };
  }
}

const COMPANY_SIZES = /micro|small|medium|large|sme|business/i;

async function* awards() {
  const page = await getText(PROJECTS);
  // Two workbooks: 2004 to 2016 (final) and 2016-17 to present (updated monthly).
  const files = [...new Set(page.match(/https:[^"\s]*FundedProjects[^"\s]*\.xlsx/g) ?? [])];
  if (files.length < 2) throw new Error("Innovate UK: expected two workbooks on the publication page");
  const seen = new Map();
  for (const [i, url] of files.entries()) {
    let checked = false;
    for await (const r of sheetRows(await download(url, `iuk-${i}.xlsx`))) {
      if (!checked)
        requireColumns(r, ["Project Number", "Participant Name", "CRN", "Award Offered (£)", "Enterprise Size",
          "Project Status", "Participant Withdrawn From Project", "Project Start Date"], "Innovate UK");
      checked = true;
      const value = amount(r["Award Offered (£)"]);
      const recipient = text(r["Participant Name"]);
      if (!value || !recipient || !COMPANY_SIZES.test(r["Enterprise Size"] ?? "")) continue;
      if (/withdraw/i.test(`${r["Project Status"]} ${r["Participant Withdrawn From Project"]}`)) continue;
      const base = `${r["Project Number"]}-${r.CRN || slug(recipient)}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      yield {
        native: n > 1 ? `${base}-${n}` : base,
        source: "innovate-uk",
        funder: "Innovate UK",
        scheme: text(r["Competition Title"]),
        title: text(r["Project Title"], 300),
        recipient,
        recipient_id: r.CRN ? String(r.CRN) : null,
        recipient_country: "GB",
        amount: value,
        currency: "GBP",
        awarded_at: isoDate(r["Project Start Date"]),
        date_kind: "start",
        url: PROJECTS,
      };
    }
  }
}

export default {
  grants: { run: grants, min: 60 },
  awards: { run: awards, min: 25_000 },
};
