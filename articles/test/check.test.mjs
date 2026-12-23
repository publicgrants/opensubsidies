import assert from "node:assert/strict";
import { test } from "node:test";
import { check, dateForms, doubts, fill } from "../check.mjs";
import { format } from "../format.mjs";

const plain = (text) => text.replace(/[\u00a0\u202f]/g, " ");
const story = {
  facts: {
    total: { value: 1_859_100_000, unit: "EUR" },
    median: { value: 350_530, unit: "EUR" },
    share: { value: 32.997, unit: "percent" },
    schemes: { value: 57, unit: "count" },
    closes: { value: "2027-01-15", unit: "date" },
  },
  links: ["https://example.org/a"],
  literals: ["2026", "Horizon 2020"],
};
const errors = (draft, lang = "en") => fill(draft, story, lang).errors;

test("money in each language", () => {
  const all = (fact, style) => Object.fromEntries(["en", "no", "sv", "de", "fr", "es"].map((l) => [l, plain(format(fact, style, l))]));
  assert.deepEqual(all(story.facts.total, "bn2"), {
    en: "€1.86 billion", no: "1,86 milliarder euro", sv: "1,86 miljarder euro",
    de: "1,86 Milliarden Euro", fr: "1,86 milliard d’euros", es: "1.859 millones de euros",
  });
  assert.deepEqual(all({ value: 500_000, unit: "SEK" }), {
    en: "SEK 500,000", no: "500 000 svenske kroner", sv: "500 000 kronor",
    de: "500.000 schwedische Kronen", fr: "500 000 couronnes suédoises", es: "500.000 coronas suecas",
  });
  assert.equal(format({ value: 1_000_000, unit: "NOK" }, "m0", "no"), "1 million kroner");
  assert.equal(format(story.facts.total, "m1-bare", "de"), "1.859,1");
});

test("shares and dates", () => {
  assert.equal(plain(format(story.facts.share, "pct1", "de")), "33,0 %");
  assert.equal(format(story.facts.closes, "date", "no"), "15. januar 2027");
  assert.equal(format(story.facts.closes, "daymonth", "es"), "15 de enero");
  assert.equal(format(story.facts.closes, "bn2", "en"), null);
  assert.ok(dateForms("2027-01-05").includes("5.1.2027"));
  assert.ok(!dateForms("2027-01-15").includes("15. januar"));
  assert.ok(dateForms("2027-01-15", true).includes("15. januar"));
});

test("a filled draft passes", () => {
  const { text, errors } = fill("In 2026, [{{total:bn2}}](https://example.org/a), {{share~1/3|a third}}, {{schemes>50|more than 50}}.", story, "en");
  assert.deepEqual(errors, []);
  assert.equal(text, "In 2026, [€1.86 billion](https://example.org/a), a third, more than 50.");
});

test("figures that don't come from the query are refused", () => {
  assert.match(errors("It was €1.86 billion.")[0], /typed figure/);
  assert.match(errors("It was 2026-ish, 20266.")[0], /typed figure/);
  assert.match(errors("Half of it.")[0], /states a figure/);
  assert.match(errors("Die Hälfte davon.", "de")[0], /states a figure/);
  assert.match(errors("{{nothing}}")[0], /no such fact/);
  assert.match(errors("{{total:pct1}}")[0], /doesn't fit/);
  assert.match(errors("{{share~1/4|a quarter}}")[0], /the fact is/);
  assert.match(errors("{{schemes>60|more than 60}}")[0], /the fact is/);
  assert.match(errors("{{schemes>50|more than 55}}")[0], /is not 50/);
  assert.match(errors("{{ total | x }}")[0], /not written correctly/);
});

test("links must come from the story", () => {
  assert.match(errors("[x](https://example.org/b)")[0], /not in the story/);
  assert.match(errors("see https://example.org/a")[0], /bare link/);
});

test("versions must carry the same facts and the same shape", () => {
  const { errors } = check(story, { en: "# A\n\n{{schemes}} {{closes}}", de: "# A\n\n## B\n\n{{schemes}}" });
  assert.deepEqual(errors, ['de: "closes" is only in en', "de: headings differ from en"]);
});

test("unlikely results are held until a person clears them", () => {
  const facts = {
    belgium: { value: 972, unit: "EUR", largest: { name: "imec", value: 218 } },
    swiss: { value: 523, unit: "EUR", previous: 120 },
    steady: { value: 100, unit: "EUR", previous: 90, largest: { name: "x", value: 5 } },
  };
  assert.deepEqual(doubts({ facts }), ["belgium: imec alone is 22% of it", "swiss: 523 against 120 before"]);
  assert.deepEqual(doubts({ facts, cleared: { belgium: "explained in the text", swiss: "new agreement" } }), []);
  assert.deepEqual(doubts({ facts: {}, blocked: "terms not confirmed" }), ["blocked: terms not confirmed"]);
});
