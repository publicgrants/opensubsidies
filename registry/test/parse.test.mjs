import assert from "node:assert/strict";
import { test } from "node:test";
import { TODAY, amount, isoDate, paragraphs, text } from "../lib.mjs";
import { currentAgreements } from "../countries/ca.mjs";
import { company } from "../countries/es.mjs";
import { companyId, topic } from "../countries/eu.mjs";
import { leadFunder, ukriOpportunities } from "../countries/gb.mjs";
import { schemeDescription, schemeLine } from "../countries/no.mjs";
import { opportunity } from "../countries/us.mjs";

const nextYear = String(Number(TODAY.slice(0, 4)) + 1);

test("text strips HTML, also when it is escaped twice, and keeps a bare <", () => {
  assert.equal(text("&amp;lt;p&amp;gt;R&amp;amp;D &pound;5&nbsp;m&amp;lt;/p&amp;gt;"), "R&D £5 m");
  assert.equal(text("firms with < 50 staff"), "firms with < 50 staff");
  assert.equal(text("  <br/> "), null);
  assert.equal(text("one two three", 9), "one two…");
});

test("amounts and dates", () => {
  assert.equal(amount("£1,400,000"), 1400000);
  assert.equal(amount("0"), null);
  assert.equal(amount(""), null);
  assert.equal(isoDate("2026-03-24T00:00:00.000+0000"), "2026-03-24");
  assert.equal(isoDate("1800-01-01"), null);
});

test("Spain: companies in, people and public bodies out", () => {
  assert.deepEqual(company("B17637828 - PORINOX SL"), ["B17637828", "PORINOX SL"]);
  assert.deepEqual(company("B71315279 TANTATIC SL"), ["B71315279", "TANTATIC SL"]);
  assert.equal(company("***4248** JAIME ARBELOA"), null);
  assert.equal(company("P0801500J AJUNTAMENT DE BADALONA"), null);
});

test("Norway: grants in, loans out", () => {
  const line = (facts) => `- [Støtte](https://virkely.no/stotteordninger/enova/stotte): ${facts}`;
  const row = schemeLine(line("Tilskudd, 2 000–50 000 kr, Frist 1. februar 2027"), "Enova");
  assert.deepEqual([row.native, row.min_amount, row.max_amount, row.closes_at], ["enova/stotte", 2000, 50000, "2027-02-01"]);
  assert.equal(schemeLine(line("Lån, Inntil 90 000 kr, Løpende"), "Enova"), null);
});

test("US: closed opportunities are dropped, forecasts kept", () => {
  const xml = (close) => `<OpportunityID>1</OpportunityID><OpportunityTitle>A &amp;amp; B</OpportunityTitle>
<AgencyName>NIH</AgencyName><${close}>0301${nextYear}</${close}><AwardCeiling>0</AwardCeiling>`;
  assert.equal(opportunity(xml("CloseDate").replace(nextYear, "2014"), false), null);
  const row = opportunity(xml("EstimatedSynopsisCloseDate"), true);
  assert.deepEqual([row.title, row.status, row.closes_at, row.max_amount], ["A & B", "forthcoming", `${nextYear}-03-01`, null]);
});

test("EU: next deadline is used, passed calls are dropped", () => {
  const meta = (dates) => ({ type: ["1"], identifier: ["LIFE-1"], title: ["T"], status: ["31094502"], deadlineDate: dates,
    budgetOverview: ['{"budgetTopicActionMap":{"1":[{"action":"LIFE-1 - Grants","minContribution":1,"maxContribution":4,"budgetYearMap":{"2026":"10","2027":"5"}},{"action":"LIFE-10 - Grants","budgetYearMap":{"2026":"99"}}]}}'] });
  assert.equal(topic(meta(["2020-01-01"]), "u"), null);
  const row = topic(meta(["2020-01-01", `${nextYear}-01-01`, `${nextYear}-06-01`]), "u");
  assert.deepEqual([row.closes_at, row.budget, row.max_amount, row.funder], [`${nextYear}-01-01`, 15, 4, "LIFE"]);
});

test("UK: a UKRI listing card", () => {
  const [row] = ukriOpportunities(`<div id="post-1" class="x"><h3><a class="l" href="https://www.ukri.org/opportunity/a-call/" rel="bookmark">A call</a></h3>
<div class="entry-content"><p>Text</p></div><dl><dt class="h">Opportunity status: </dt><dd class="c"><span>Open</span></dd>
<dt>Funders: </dt><dd><a>Innovate UK</a></dd><dt>Total fund: </dt><dd>&pound;1,400,000</dd>
<dt>Closing date: </dt><dd><time datetime="${nextYear}-04-27T11:00:00">27 April</time></dd></dl></div>`);
  assert.deepEqual([row.native, row.funder, row.budget, row.closes_at, row.status], ["a-call", "Innovate UK", 1400000, `${nextYear}-04-27`, "open"]);
});

test("Canada: amendments replace the original, also under a new reference number", () => {
  const row = (ref_number, amendment_number, agreement_value, agreement_number = "GH_04") =>
    ({ owner_org: "nrcan", ref_number, amendment_number, amendment_date: "", agreement_number, agreement_value,
      recipient_legal_name: "Enbridge Gas Inc" });
  const result = currentAgreements([
    row("Q4-16871", "2", "670"), row("Q2-12920", "0", "613"), row("Q4-14932", "1", "667"),
    row("Q1-1.1", "0", "59", "1331015"), row("Q1-1.2", "0", "14", "1331015"), row("Q1-1.3", "0", "14", "1331015"),
  ]);
  assert.deepEqual(result.map((r) => [r.key, r.row.agreement_value]),
    [["nrcan-Q2-12920", "670"], ["nrcan-Q1-1.1", "59"], ["nrcan-Q1-1.2", "14"]]);
});

test("EU: VAT numbers become national company numbers where they contain one", () => {
  assert.deepEqual(["NO923609016MVA", "SE556464687401", "ESA08930711", "DE343733523", "", null].map(companyId),
    ["923609016", "556464-6874", "A08930711", "DE343733523", null, null]);
});

test("Norway: the description comes from the page's structured data", () => {
  const html = `<script type="application/ld+json">[{"@type":"BreadcrumbList"},{"@type":"GovernmentService","description":"Støtte til forprosjekter."}]</script>`;
  assert.equal(schemeDescription(html), "Støtte til forprosjekter.");
  assert.equal(schemeDescription("<p></p>"), null);
});

test("UKRI: a joint call has one lead funder", () => {
  const a = (name) => `<a href="#">${name}</a>`;
  assert.deepEqual(leadFunder(a("Innovate UK")), { funder: "Innovate UK", all: null });
  assert.deepEqual(leadFunder(`${a("AHRC")} , ${a("MRC")}`), { funder: "AHRC", all: "AHRC, MRC" });
  assert.equal(leadFunder(`${a("AHRC")} , ${a("UK Research and Innovation")}`).funder, "UK Research and Innovation");
  assert.equal(leadFunder(null).funder, "UK Research and Innovation");
});

test("descriptions keep their paragraphs", () => {
  assert.equal(paragraphs("<p>One  line.</p><ul><li>First</li><li>Second</li></ul>Last &amp; end"), "One line.\n- First\n- Second\nLast & end");
  assert.equal(paragraphs("<p>One\nsentence with <a\nhref='x'>a link</a>.</p><p>Two</p>"), "One sentence with a link.\nTwo");
  assert.equal(paragraphs("Plain\r\n\r\ntext"), "Plain\ntext");
  assert.equal(paragraphs("  \n "), null);
});
