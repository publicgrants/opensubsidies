/**
 * Norway.
 * Grants: the open schemes on virkely.no, which are checked against each
 * funder's own page.
 * Awards: Støtteregisteret (every registered state-aid award) plus Innovasjon
 * Norge's own, more complete file. Companies only: one-person businesses,
 * associations and public bodies are left out by their legal form in the company register. The rules against counting an award twice
 * are the ones virkely-dashboard uses (scripts/norway/fetch-awards.mjs).
 */
import fs from "node:fs";
import readline from "node:readline";
import { createGunzip } from "node:zlib";
import { parse } from "csv-parse";
import { amount, download, getJson, getText, isoDate, mapLimit, prose, requireColumns, shortHash, text } from "../lib.mjs";

const SCHEMES = "https://virkely.no/llms-full.txt";
const REGISTER = "https://stotte.brreg.no/nb/oppslag";
const COMPANIES = "https://data.brreg.no/enhetsregisteret/api/enheter/lastned/csv";
const INNOVASJON_NORGE_FILE = "https://indatapublic.blob.core.windows.net/tildelingsrapport/Tildelinger.csv";
const INNOVASJON_NORGE = "986399445";

const MONTHS = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober",
  "november", "desember"];

export function schemeLine(line, funder) {
  const m = line.match(/^- \[(.+)\]\((https:\/\/virkely\.no\/stotteordninger\/([^)]+))\): (.+)$/);
  if (!m) return null;
  const [, title, url, native, facts] = m;
  if (!/\btilskudd\b/i.test(facts.split(",")[0])) return null; // loans and guarantees
  const d = facts.match(/Frist (\d{1,2})\. (\p{L}+) (\d{4})/u);
  const month = d ? MONTHS.indexOf(d[2].toLowerCase()) + 1 : 0;
  const range = facts.match(/([\d\s]+)–([\d\s]+) kr/);
  const upTo = facts.match(/Inntil ([\d\s]+) kr/i);
  return {
    native,
    source: "virkely",
    funder,
    title: text(title),
    lang: "no",
    url,
    status: "open",
    opens_at: null,
    closes_at: month ? `${d[3]}-${String(month).padStart(2, "0")}-${d[1].padStart(2, "0")}` : null,
    currency: "NOK",
    min_amount: range ? amount(range[1]) : null,
    max_amount: amount(range?.[2] ?? upTo?.[1] ?? ""),
    budget: null,
  };
}

/** The scheme's description, from the structured data on its page. */
export function schemeDescription(html) {
  for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    const service = [JSON.parse(json)].flat().find((x) => x["@type"] === "GovernmentService");
    if (service) return service.description ?? null;
  }
  return null;
}

async function* grants() {
  const page = await getText(SCHEMES);
  // The page also lists EU and UK schemes, under their own headings.
  const norway = page.split(/^## /m).find((s) => s.startsWith("Norge"));
  if (!norway) throw new Error("virkely.no: section Norge not found");
  const rows = [];
  let funder = null;
  for (const line of norway.split("\n")) {
    if (line.startsWith("### ")) funder = line.slice(4).trim();
    const row = schemeLine(line, funder);
    if (row) rows.push(row);
  }
  yield* mapLimit(rows, 6, async (row) => ({ ...row, ...prose(schemeDescription(await getText(row.url))) }));
}

/** The register is one large JSON file: read it an award at a time. */
async function* registerRows(file) {
  let buf = null;
  let total = null;
  let seen = 0;
  for await (const line of readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })) {
    if (buf === null) {
      if (line === "    {") buf = ["{"];
      else total = Number(line.match(/"totaltAntall":\s*(\d+)/)?.[1] ?? total);
    } else if (line === "}" || line === "},") {
      seen++;
      yield JSON.parse([...buf, "}"].join("\n"));
      buf = null;
    } else buf.push(line);
  }
  if (!total || seen !== total) throw new Error(`Støtteregisteret: read ${seen} of ${total ?? "?"} awards`);
}

// Legal forms that are not companies: one-person businesses, which carry their
// owner's name, then associations, foundations, housing associations and
// condominiums, then municipalities, the state and the church.
const NOT_COMPANY = new Set(["ENK", "FLI", "STI", "BRL", "ESEK", "SAM", "KOMM", "FYLK", "STAT", "ORGL", "KF", "FKF", "IKS", "KIRK", "SÆR", "ADOS"]);

/** Company number → { company, region } for everyone in the company register. */
async function companyRegister() {
  const file = await download(COMPANIES, "enheter.csv.gz");
  const units = new Map();
  for await (const r of fs.createReadStream(file).pipe(createGunzip()).pipe(parse({ columns: true, bom: true, relax_quotes: true, relax_column_count: true }))) {
    if (!units.size) requireColumns(r, ["organisasjonsnummer", "organisasjonsform.kode", "forretningsadresse.kommunenummer"], "Enhetsregisteret");
    const county = r["forretningsadresse.kommunenummer"]?.slice(0, 2);
    units.set(r.organisasjonsnummer, { company: !NOT_COMPANY.has(r["organisasjonsform.kode"]), region: county ? `NO-${county}` : null });
  }
  if (units.size < 900_000) throw new Error(`Enhetsregisteret: only ${units.size} units`);
  return units;
}

const orgnr = (v) => {
  const digits = String(v ?? "").replace(/\D/g, "").replace(/^00(?=\d{9}$)/, "");
  return /^[89]\d{8}$/.test(digits) ? digits : null;
};

/** A reference without a digit ("FLY") is shared by unrelated awards. */
const caseRef = (v) => {
  const r = String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return /\d/.test(r) ? r : null;
};

async function* register() {
  const [file, { stoetteordning }] = await Promise.all([
    download(`${REGISTER}/stoettetildeling/totalbestand/json`, "register.json"),
    getJson(`${REGISTER}/stoetteordning/totalbestand/json`, {}, { timeout: 300_000 }),
  ]);
  const schemes = new Map(
    stoetteordning.map((o) => [o.stoettetiltaksnummer, text((o.navn.find((n) => n.spraak !== "ENG") ?? o.navn[0]).tekst)]),
  );
  const rows = new Map();
  for await (const a of registerRows(file)) {
    if (a.status !== "stoettetiltaksstatus.registrert" || !a.stoetteinstrument.endsWith(".tilskudd")) continue;
    const value = amount(a.tildeltBeloep?.beloep);
    if (!value || (a.tildeltBeloep.valuta ?? "NOK") !== "NOK") continue;
    const role = (type) => a.rolle.find((r) => r.type === `rolletype.${type}`)?.rolleinnehaverVirksomhet;
    const giver = role("stoettegiver");
    const recipient = role("stoettemottaker");
    const id = orgnr(recipient?.organisasjonsnummer);
    if (!giver?.navn || giver.organisasjonsnummer === INNOVASJON_NORGE || !id || !recipient.navn) continue;
    const no = Number(a.stoettetiltaksnummer);
    const date = isoDate(a.tildelingsdato);
    // The same award is sometimes registered again: the latest registration wins.
    const ref = caseRef(a.eksternReferanse);
    const key = ref ? [giver.organisasjonsnummer, id, value, date, ref].join("|") : `#${no}`;
    if ((rows.get(key)?.no ?? 0) > no) continue;
    rows.set(key, {
      no,
      row: {
        native: String(no),
        source: "stotteregisteret",
        funder: text(giver.navn),
        scheme: schemes.get(a.tilknyttetStoetteordning) ?? null,
        scheme_code: a.tilknyttetStoetteordning ?? null,
        title: null,
        recipient: text(recipient.navn),
        recipient_id: id,
        recipient_country: "NO",
        amount: value,
        currency: "NOK",
        awarded_at: date,
        url: "https://stotte.brreg.no/nb/oppslag",
      },
    });
  }
  for (const { row } of rows.values()) yield row;
}

async function* innovasjonNorge() {
  const file = await download(INNOVASJON_NORGE_FILE, "in.csv");
  const seen = new Map();
  const input = fs.createReadStream(file, { encoding: "latin1" });
  for await (const r of input.pipe(parse({ columns: true, bom: true, delimiter: ";", relax_quotes: true, relax_column_count: true }))) {
    const value = amount(r["Innvilget beløp"]);
    const id = orgnr(r["Org-nr"]);
    if (r["Type finansiering"] !== "Tilskudd" || !value || !id || !r["Bedriftsnavn"]?.trim()) continue;
    const d = r["Innvilget dato"].match(/^(\d{2})\.(\d{2})\.(\d{2}|\d{4})$/);
    const date = d ? `${d[3].length === 2 ? "20" : ""}${d[3]}-${d[2]}-${d[1]}` : null;
    const scheme = text(`${r["Virkemiddelkategori"]} — ${r["Underkategori"]}`);
    // The file has no award number. Equal rows are separate awards.
    const base = shortHash(id, date, value, scheme);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    yield {
      native: `${base}-${n}`,
      source: "innovasjon-norge",
      funder: "Innovasjon Norge",
      scheme,
      title: null,
      recipient: text(r["Bedriftsnavn"]),
      recipient_id: id,
      recipient_country: "NO",
      amount: value,
      currency: "NOK",
      awarded_at: date,
      url: "https://www.innovasjonnorge.no/seksjon/tildelinger",
    };
  }
}

async function* awards() {
  const units = await companyRegister();
  for (const source of [register(), innovasjonNorge()])
    for await (const row of source) {
      const unit = units.get(row.recipient_id);
      if (unit && !unit.company) continue;
      // Not in the register any more: closed down since the award, or a branch.
      yield { ...row, recipient_type: unit ? "company" : "unknown", recipient_region: unit?.region ?? null };
    }
}

export default {
  grants: { run: grants, min: 150 },
  awards: { run: awards, min: 50_000 },
};
