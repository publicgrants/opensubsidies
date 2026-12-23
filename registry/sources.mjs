/**
 * Where the rows come from and on what terms. Loaded into the `sources` table,
 * which the site and the API join on `source`.
 *
 * bulk: may the rows be offered as a download? 1 = yes, 0 = no or not cleared
 * yet. Showing a row with its source on a page is fine for all of them.
 * license is null where no published terms have been checked or found.
 */
const CC_BY = ["CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"];
const OGL_UK = ["Open Government Licence v3.0", "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"];
const OGL_CA = ["Open Government Licence – Canada", "https://open.canada.ca/en/open-government-licence-canada"];
const NLOD = ["NLOD 2.0", "https://data.norge.no/nlod/en/2.0"];
const NONE = [null, null];

const rows = [
  ["virkely", "Virkely", "https://virkely.no", ...NONE, 0],
  ["stotteregisteret", "Støtteregisteret (Brønnøysund Register Centre)", "https://stotte.brreg.no", ...NLOD, 1],
  ["innovasjon-norge", "Innovation Norway", "https://www.innovasjonnorge.no", ...NONE, 0],
  ["vinnova", "Vinnova", "https://www.vinnova.se", ...NONE, 0],
  ["swecris", "Swecris (Swedish Research Council)", "https://www.vr.se/english/swecris.html", ...NONE, 0],
  ["find-a-grant", "Find a Grant (GOV.UK)", "https://www.find-government-grants.service.gov.uk", ...OGL_UK, 1],
  ["ukri", "UKRI funding finder", "https://www.ukri.org/opportunity/", ...NONE, 0],
  ["innovate-uk", "Innovate UK funded projects", "https://www.ukri.org/publications/innovate-uk-funded-projects-since-2004/", ...NONE, 0],
  ["eu-portal", "EU Funding & Tenders portal", "https://ec.europa.eu/info/funding-tenders/opportunities/portal/", ...NONE, 0],
  ["cordis", "CORDIS (European Union)", "https://cordis.europa.eu", ...CC_BY, 1],
  ["fts", "Financial Transparency System (European Commission)", "https://ec.europa.eu/budget/financial-transparency-system/", ...CC_BY, 1],
  ["grants-gov", "Grants.gov", "https://www.grants.gov", ...NONE, 0],
  // Recipient names count as Dun & Bradstreet data, which may not be passed on in bulk.
  ["usaspending", "USAspending.gov", "https://www.usaspending.gov", "Free to reuse, except recipient data", "https://www.usaspending.gov/db_info", 0],
  ["bdns", "BDNS (Spanish Ministry of Finance)", "https://www.infosubvenciones.es", "Reuse allowed with credit", "https://www.hacienda.gob.es/es-ES/Paginas/Avisolegal.aspx", 1],
  ["business-benefits-finder", "Business Benefits Finder (Government of Canada)", "https://open.canada.ca/data/en/dataset/4e75337e-70d0-4ed7-92d1-3b85192ec6b1", ...OGL_CA, 1],
  ["proactive-disclosure", "Grants and contributions (Government of Canada)", "https://open.canada.ca/data/en/dataset/432527ab-7aac-45b5-81d6-7597107a7013", ...OGL_CA, 1],
];

export const SOURCES = rows.map(([source, name, url, license, license_url, bulk]) => ({ source, name, url, license, license_url, bulk }));
