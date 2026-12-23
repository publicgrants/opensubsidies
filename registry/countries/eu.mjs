/**
 * European Union (money from EU programmes, to recipients in any country).
 * Grants: the search behind the EU Funding & Tenders portal.
 * Awards: CORDIS (Horizon) plus the Financial Transparency System for the
 * other programmes. Private companies only.
 */
import { parse } from "csv-parse";
import {
  TODAY, amount, download, getJson, isoDate, prose, requireColumns, sheetRows, shortHash, text, unzipMember,
} from "../lib.mjs";

// The key is part of the public portal's own web page, not a secret.
const SEARCH = "https://api.tech.ec.europa.eu/search-api/prod/rest/search?apiKey=SEDIA&text=***";
const FORTHCOMING = "31094501";
const OPEN = "31094502";

const PROGRAMMES = {
  HORIZON: "Horizon Europe", DIGITAL: "Digital Europe", LIFE: "LIFE", ERASMUS: "Erasmus+", CREA: "Creative Europe",
  EDF: "European Defence Fund", CEF: "Connecting Europe Facility", CERV: "Citizens, Equality, Rights and Values",
  EU4H: "EU4Health", SMP: "Single Market Programme", ESF: "European Social Fund Plus", AMIF: "Asylum, Migration and Integration Fund",
  ISF: "Internal Security Fund", BMVI: "Border Management and Visa Instrument", INNOVFUND: "Innovation Fund",
  EMFAF: "European Maritime, Fisheries and Aquaculture Fund", UCPM: "Union Civil Protection Mechanism",
  EURATOM: "Euratom", I3: "Interregional Innovation Investments", AGRIP: "Promotion of Agricultural Products",
  JUST: "Justice Programme", EUROPEAID: "EuropeAid", ERC: "Horizon Europe",
  JTM: "Just Transition Mechanism", RFCS: "Research Fund for Coal and Steel", ESC: "European Solidarity Corps",
};

function programme(identifier) {
  const parts = String(identifier ?? "").toUpperCase().split("-");
  return PROGRAMMES[parts[0] === "HORIZON" && parts[1] === "EURATOM" ? "EURATOM" : parts[0]] ?? "European Commission";
}

/** Budget and grant size of one topic; the field covers the whole call. */
function topicBudget(json, identifier) {
  if (!json) return {};
  const actions = Object.values(JSON.parse(json).budgetTopicActionMap ?? {}).flat()
    .filter((a) => a.action.startsWith(`${identifier} - `));
  if (!actions.length) return {};
  const sizes = (key, pick) => amount(pick(...actions.map((a) => Number(a[key]) || 0)));
  return {
    min_amount: sizes("minContribution", Math.min),
    max_amount: sizes("maxContribution", Math.max),
    budget: amount(actions.flatMap((a) => Object.values(a.budgetYearMap ?? {})).reduce((s, v) => s + (Number(v) || 0), 0)),
  };
}

export function topic(meta, url) {
  const first = (k) => meta[k]?.[0] ?? null;
  const cascade = first("type") === "8"; // a call run by an EU-funded project
  const deadlines = (meta.deadlineDate ?? []).map(isoDate).filter(Boolean).sort();
  const closes = deadlines.find((d) => d >= TODAY) ?? deadlines.at(-1) ?? null;
  // The portal leaves some calls marked as open long after the deadline.
  if (closes && closes < TODAY) return null;
  const identifier = first("identifier");
  return {
    native: cascade ? `cascade-${first("callccm2Id")}` : identifier,
    source: "eu-portal",
    funder: programme(identifier),
    scheme_code: cascade ? null : identifier,
    title: text(cascade ? first("callTitle") : first("title")),
    lang: "en",
    ...prose(cascade ? first("description") : first("descriptionByte")),
    url,
    status: first("status") === FORTHCOMING ? "forthcoming" : "open",
    opens_at: isoDate(first("startDate")),
    closes_at: closes,
    currency: "EUR",
    min_amount: null,
    max_amount: null,
    budget: null,
    ...(cascade ? { budget: amount(first("budget")) } : topicBudget(first("budgetOverview"), identifier)),
  };
}

async function* grants() {
  // 1 = calls for proposals, 2 = prizes, 8 = calls by EU-funded projects. 0 (tenders) is not grants.
  const query = { bool: { must: [{ terms: { type: ["1", "2", "8"] } }, { terms: { status: [FORTHCOMING, OPEN] } }] } };
  const seen = new Set();
  let read = 0;
  for (let page = 1; ; page++) {
    const form = new FormData();
    const json = (v) => new Blob([JSON.stringify(v)], { type: "application/json" });
    form.set("query", json(query));
    form.set("languages", json(["en"]));
    form.set("sort", json({ field: "identifier", order: "ASC" }));
    const res = await getJson(`${SEARCH}&pageSize=100&pageNumber=${page}`, { method: "POST", body: form });
    for (const hit of res.results) {
      const row = topic(hit.metadata, hit.url);
      if (!row || seen.has(row.native)) continue;
      seen.add(row.native);
      yield row;
    }
    read += res.results.length;
    if (!res.results.length || read >= res.totalResults) {
      if (read < res.totalResults) throw new Error(`EU portal: read ${read} of ${res.totalResults} calls`);
      return;
    }
  }
}

const CORDIS = {
  "Horizon Europe": "https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip",
  "Horizon 2020": "https://cordis.europa.eu/data/cordis-h2020projects-csv.zip",
};
const csv = { columns: true, delimiter: ";", bom: true, relax_quotes: true, relax_column_count: true };
// CORDIS has Greece and the UK under their EU codes.
const CORDIS_COUNTRY = { EL: "GR", UK: "GB" };

/**
 * The national company number where the VAT number contains it, so a company is
 * the same one here and in its own country's awards. Otherwise the VAT number.
 */
export function companyId(vat) {
  const v = (vat ?? "").toUpperCase().replace(/[^A-Z\d]/g, "");
  const no = v.match(/^NO(\d{9})(M[VW]A)?$/);
  if (no) return no[1];
  const se = v.match(/^SE(\d{6})(\d{4})(\d\d)?$/);
  if (se) return `${se[1]}-${se[2]}`;
  const es = v.match(/^ES([A-Z\d]{9})$/);
  return es ? es[1] : v || null;
}

async function* cordis(name, url) {
  const zip = await download(url, `${name}.zip`);
  const projects = new Map();
  for await (const p of unzipMember(zip, "*project.csv").pipe(parse(csv)))
    projects.set(p.id, [isoDate(p.ecSignatureDate), text(p.title, 300), p.fundingScheme, p.topics]);
  // An organisation can hold several lines in a project; they are one award.
  const rows = new Map();
  for await (const o of unzipMember(zip, "*organization.csv").pipe(parse(csv))) {
    if (o.activityType !== "PRC") continue; // PRC = private for-profit company
    const value = amount(String(o.ecContribution).replace(",", "."));
    if (!value) continue;
    const key = `${o.projectID}-${o.organisationID}`;
    const known = rows.get(key);
    if (known) {
      known.amount += value;
      continue;
    }
    const country = o.country.split(";")[0]; // a few rows list two
    const [signed, title, scheme, topics] = projects.get(o.projectID) ?? [];
    rows.set(key, {
      native: key,
      source: "cordis",
      funder: name,
      scheme: scheme || null,
      scheme_code: topics || null,
      title: title ?? null,
      recipient: text(o.name),
      recipient_id: companyId(o.vatNumber),
      recipient_country: CORDIS_COUNTRY[country] ?? (country || null),
      amount: value,
      currency: "EUR",
      awarded_at: signed ?? null,
      url: `https://cordis.europa.eu/project/id/${o.projectID}`,
    });
  }
  yield* rows.values();
}

const FTS = {
  company: "Beneficiary type", nonProfit: "Not-for-profit organisation (NFPO)", contract: "Type of contract*",
  programme: "Programme name", amount: "Beneficiary's contracted amount (EUR)", ref: "Reference (Budget)",
  name: "Name of beneficiary", vat: "VAT number of beneficiary", country: "Beneficiary country",
  subject: "Subject of grant or contract", year: "Year",
};
const countryCodes = new Map();
const names = new Intl.DisplayNames(["en"], { type: "region" });
for (let a = 65; a <= 90; a++)
  for (let b = 65; b <= 90; b++) {
    const code = String.fromCharCode(a, b);
    const name = names.of(code);
    if (name !== code && !countryCodes.has(name)) countryCodes.set(name, code);
  }

/** The yearly file for the previous year appears in the summer. */
async function* transparencySystem() {
  const year = Number(TODAY.slice(0, 4)) - 1;
  const url = `https://ec.europa.eu/budget/financial-transparency-system/download/${year}_FTS_dataset_en.xlsx`;
  const head = await fetch(url, { method: "HEAD" });
  if (!/spreadsheet/.test(head.headers.get("content-type") ?? "")) {
    console.warn(`FTS ${year} is not published yet; skipping it this time.`);
    return;
  }
  const rows = new Map();
  let checked = false;
  for await (const r of sheetRows(await download(url, "fts.xlsx"))) {
    if (!checked) requireColumns(r, Object.values(FTS), "FTS");
    checked = true;
    const prog = text(r[FTS.programme]) ?? "";
    if (r[FTS.company] !== "Private Companies" || r[FTS.nonProfit] === "Yes") continue;
    if (!/grant/i.test(r[FTS.contract] ?? "") || /horizon/i.test(prog)) continue; // Horizon is in CORDIS
    const value = amount(r[FTS.amount]);
    const recipient = text(r[FTS.name]);
    if (!value || !recipient || /^\*+$/.test(recipient)) continue;
    const vat = /\d/.test(r[FTS.vat] ?? "") ? String(r[FTS.vat]) : null;
    const native = `${year}-${shortHash(r[FTS.ref], vat ?? recipient)}`;
    const known = rows.get(native);
    if (known) {
      known.amount += value;
      continue;
    }
    rows.set(native, {
      native,
      source: "fts",
      funder: prog.replace(/^(?=[^-]*\d)[A-Z\d.]+\s+-\s+/, "") || "European Commission",
      scheme: null,
      title: text(r[FTS.subject], 300),
      recipient,
      recipient_id: companyId(vat),
      recipient_country: countryCodes.get(r[FTS.country]) ?? null,
      amount: value,
      currency: "EUR",
      awarded_at: String(r[FTS.year]),
      date_kind: "year",
      url: "https://ec.europa.eu/budget/financial-transparency-system/analysis.html",
    });
  }
  yield* rows.values();
}

async function* awards() {
  for (const [name, url] of Object.entries(CORDIS)) yield* cordis(name, url);
  yield* transparencySystem();
}

export default {
  grants: { run: grants, min: 200 },
  awards: { run: awards, min: 50_000 },
};
