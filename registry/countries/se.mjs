/**
 * Sweden.
 * Grants: Vinnova's open data (the innovation agency). Other agencies publish
 * their calls as web pages only.
 * Awards: Swecris, the national database of research and innovation grants
 * from 15 public and private funders. Companies only.
 */
import fs from "node:fs";
import { parse } from "csv-parse";
import { TODAY, amount, daysAgo, download, getJson, isoDate, prose, requireColumns, statusFromDates, text } from "../lib.mjs";

const CALLS = "https://data.vinnova.se/api/ansokningsomgangar"; // + /date: changed since then
const SWECRIS = "https://swecris-api.vr.se/v1";
// Vetenskapsrådet publishes this token for everyone and changes it now and then:
// https://www.vr.se/english/swecris/swecris-api.html
const TOKEN = process.env.SWECRIS_TOKEN || "VRSwecrisAPI2026-1";

async function* grants() {
  for (const c of await getJson(`${CALLS}/${daysAgo(730)}`, {}, { timeout: 300_000 })) {
    const opens = isoDate(c.Oppningsdatum);
    const closes = isoDate(c.Stangningsdatum);
    if (!c.Webbsida || !closes || closes < TODAY) continue; // Webbsida = shown on vinnova.se
    const link = c.LankLista.find((l) => /ansok\.vinnova\.se/.test(l.URL)) ?? c.LankLista[0];
    // "x" stands for "not translated".
    const english = [c.TitelEngelska, c.BeskrivningEngelska].every((s) => (text(s) ?? "x") !== "x");
    yield {
      native: c.Diarienummer,
      source: "vinnova",
      funder: "Vinnova",
      title: text(english ? c.TitelEngelska : c.Titel),
      lang: english ? "en" : "sv",
      ...prose(english ? c.BeskrivningEngelska : c.Beskrivning),
      url: link?.URL ?? "https://www.vinnova.se/en/apply-for-funding/find-the-right-funding/",
      status: statusFromDates(opens, closes),
      opens_at: opens,
      closes_at: closes,
      currency: "SEK",
      min_amount: null,
      max_amount: null,
      budget: null,
    };
  }
}

async function* awards() {
  const file = await download(`${SWECRIS}/scp/export`, "swecris.csv", { headers: { Authorization: `Bearer ${TOKEN}` } });
  const csv = parse({ columns: true, bom: true, delimiter: ";", relax_quotes: true, relax_column_count: true });
  let checked = false;
  for await (const p of fs.createReadStream(file).pipe(csv)) {
    if (!checked)
      requireColumns(p, ["ProjectId", "FundingsSek", "FundingStartDate", "CoordinatingOrganisationNameSv",
        "CoordinatingOrganisationTypeOfOrganisationEn", "FundingOrganisationNameEn"], "Swecris");
    checked = true;
    const value = amount(p.FundingsSek);
    if (p.CoordinatingOrganisationTypeOfOrganisationEn !== "Company" || !value) continue;
    const start = isoDate(p.FundingStartDate);
    yield {
      native: p.ProjectId,
      source: "swecris",
      funder: text(p.FundingOrganisationNameEn || p.FundingOrganisationNameSv),
      scheme: text(p.TypeOfAwardDescrEn),
      title: text(p.ProjectTitleEn || p.ProjectTitleSv, 300),
      recipient: text(p.CoordinatingOrganisationNameSv),
      recipient_id: p.CoordinatingOrganisationId || null,
      recipient_country: "SE",
      amount: value,
      currency: "SEK",
      awarded_at: start ?? (/^\d{4}$/.test(p.FundingYear) ? p.FundingYear : null),
      date_kind: start ? "start" : "year",
      url: `https://www.vr.se/english/swecris.html#/project/${encodeURIComponent(p.ProjectId)}`,
    };
  }
}

export default {
  grants: { run: grants, min: 3 },
  awards: { run: awards, min: 15_000 },
};
