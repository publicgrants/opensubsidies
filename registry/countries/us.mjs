/**
 * United States.
 * Grants: Grants.gov's daily XML extract (every opportunity, open ones kept).
 * Awards: USAspending, project grants and cooperative agreements to businesses.
 * Block and formula grants are left out: nobody applies for those.
 */
import readline from "node:readline";
import { TODAY, amount, daysAgo, download, getText, isoDate, postJson, prose, text, unzipMember } from "../lib.mjs";

const EXTRACT_PAGE = "https://www.grants.gov/xml-extract";
const AWARDS_API = "https://api.usaspending.gov/api/v2/search/spending_by_award/";

const mdy = (s) => (/^\d{8}$/.test(s ?? "") ? `${s.slice(4)}-${s.slice(0, 2)}-${s.slice(2, 4)}` : null);

// Grants.gov's codes for who can apply. 25 (see the text) says nothing by itself.
const APPLICANTS = {
  "00": ["public"], "01": ["public"], "02": ["public"], "04": ["public"], "05": ["public"], "07": ["public"],
  "08": ["public"], "11": ["public"], "06": ["research"], "20": ["research"], "12": ["nonprofit"], "13": ["nonprofit"],
  "21": ["person"], "22": ["company"], "23": ["company"], "99": ["company", "nonprofit", "person", "public", "research"],
};

export function opportunity(xml, forecast) {
  const all = (tag) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);
  const get = (tag) => all(tag)[0] ?? null;
  const closes = mdy(get(forecast ? "EstimatedSynopsisCloseDate" : "CloseDate"));
  const archive = mdy(get("ArchiveDate"));
  // Without a closing date, an opportunity counts as open until it is archived.
  if ((closes ?? archive ?? TODAY) < TODAY) return null;
  const id = get("OpportunityID");
  return {
    native: id,
    source: "grants-gov",
    funder: text(get("AgencyName")) ?? get("AgencyCode"),
    scheme_code: text(get("CFDANumbers")), // the first one, when a call falls under several
    title: text(get("OpportunityTitle")),
    lang: "en",
    ...prose(get("Description")),
    applicants: all("EligibleApplicants").flatMap((code) => APPLICANTS[code] ?? []),
    url: `https://www.grants.gov/search-results-detail/${id}`,
    status: forecast ? "forthcoming" : "open",
    opens_at: mdy(get(forecast ? "EstimatedSynopsisPostDate" : "PostDate")),
    closes_at: closes,
    currency: "USD",
    min_amount: amount(get("AwardFloor")),
    max_amount: amount(get("AwardCeiling")),
    budget: amount(get("EstimatedTotalProgramFunding")),
  };
}

async function* grants() {
  const page = await getText(EXTRACT_PAGE);
  const latest = page.match(/https:[^"\s]*GrantsDBExtract\d{8}v2\.zip/g)?.sort().at(-1);
  if (!latest) throw new Error("grants.gov: no extract linked from the XML extract page");
  const day = latest.match(/Extract(\d{4})(\d{2})(\d{2})/).slice(1).join("-");
  if (day < daysAgo(5)) throw new Error(`grants.gov: newest extract is from ${day}`);
  const zip = await download(latest, "us-grants.zip");
  const lines = readline.createInterface({ input: unzipMember(zip, "*.xml"), crlfDelay: Infinity });
  let buf = null;
  for await (const line of lines) {
    const start = line.match(/<Opportunity(Synopsis|Forecast)Detail_1_0>/);
    if (start) buf = { forecast: start[1] === "Forecast", lines: [] };
    else if (buf && /<\/Opportunity(Synopsis|Forecast)Detail_1_0>/.test(line)) {
      const row = opportunity(buf.lines.join("\n"), buf.forecast);
      if (row) yield row;
      buf = null;
    } else buf?.lines.push(line);
  }
}

/** One calendar year at a time: a single search stops at 10,000 awards. */
function windows(since) {
  const out = [];
  for (let from = since; from <= TODAY; ) {
    const end = `${from.slice(0, 4)}-12-31`;
    out.push([from, end < TODAY ? end : TODAY]);
    from = `${Number(from.slice(0, 4)) + 1}-01-01`;
  }
  return out;
}

async function* awards({ since }) {
  const seen = new Set();
  for (const [start_date, end_date] of windows(since)) {
    let cursor = {};
    for (let page = 1; ; page++) {
      const res = await postJson(AWARDS_API, {
        filters: {
          award_type_codes: ["04", "05"],
          recipient_type_names: ["category_business"],
          // By action date, so that later changes to an award's sum are picked up too.
          time_period: [{ start_date, end_date, date_type: "action_date" }],
        },
        fields: ["Award ID", "Recipient Name", "Recipient UEI", "Award Amount", "Awarding Agency",
          "Awarding Sub Agency", "Base Obligation Date", "Assistance Listings", "Description", "Recipient Location"],
        sort: "Award Amount",
        order: "desc",
        limit: 100,
        page,
        ...cursor,
      });
      for (const a of res.results) {
        const value = amount(a["Award Amount"]);
        if (!value || !a["Recipient Name"] || /^(MULTIPLE|MISCELLANEOUS) /.test(a["Recipient Name"]) || seen.has(a.generated_internal_id)) continue;
        seen.add(a.generated_internal_id);
        yield {
          native: a.generated_internal_id,
          source: "usaspending",
          funder: a["Awarding Sub Agency"] ?? a["Awarding Agency"],
          scheme: a["Assistance Listings"]?.[0]?.cfda_program_title ?? null,
          scheme_code: a["Assistance Listings"]?.[0]?.cfda_number ?? null,
          title: text(a.Description, 300),
          recipient: a["Recipient Name"],
          recipient_id: a["Recipient UEI"],
          recipient_country: alpha2(a["Recipient Location"]?.location_country_code),
          recipient_region: region(a["Recipient Location"]),
          amount: value,
          currency: "USD",
          awarded_at: isoDate(a["Base Obligation Date"]),
          url: `https://www.usaspending.gov/award/${encodeURIComponent(a.generated_internal_id)}`,
        };
      }
      const meta = res.page_metadata;
      if (!meta.hasNext) break;
      cursor = {
        last_record_unique_id: meta.last_record_unique_id,
        last_record_sort_value: meta.last_record_sort_value,
      };
    }
  }
}

// USAspending uses three-letter codes; nearly every recipient is in the US.
const ALPHA3 = { USA: "US", GBR: "GB", CAN: "CA", DEU: "DE", FRA: "FR", CHE: "CH", NLD: "NL", AUS: "AU",
  ISR: "IL", IND: "IN", KEN: "KE", ZAF: "ZA", BEL: "BE", DNK: "DK", SWE: "SE", NOR: "NO", ESP: "ES", ITA: "IT", JPN: "JP" };
const region = (l) => (l?.location_country_code === "USA" && l.state_code ? `US-${l.state_code}` : null);
const alpha2 = (code) => ALPHA3[code] ?? null;

export default {
  grants: { run: grants, min: 500 },
  awards: { run: awards, windowDays: 180, min: 50 },
};
