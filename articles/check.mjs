/**
 * Fills the figures into an article and checks it. The writer never types a
 * figure: a draft holds placeholders, and the values come from story.json,
 * which the query wrote. See README.md for the format.
 *
 *   node check.mjs <story folder> [--live]
 *
 * --live also looks up every deadline on the funder's own page.
 * Exit code: 0 = passed, 1 = failed, 2 = held for a person to look at.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { LANGUAGES, format } from "./format.mjs";

const PLACEHOLDER = /\{\{\s*([a-z0-9_]+)\s*(?::([a-z0-9-]+)|([~=<>])\s*([\d./]+)\s*\|([^{}]+))?\s*\}\}/g;

// Words that state a figure without a digit. They need a placeholder too.
const FRACTION = {
  en: /\b(half|halves|thirds?|quarters?|doubled?|twice|tripled?|majority)\b/giu,
  no: /(?<!\p{L})(halvparten|halve|tredel\p{L}*|tredjedel\p{L}*|firedel\p{L}*|fjerdedel\p{L}*|doblet|dobbelt|flertallet)(?!\p{L})/giu,
  sv: /(?<!\p{L})(hälften|halva|tredjedel\p{L}*|fjärdedel\p{L}*|kvart|fördubbla\p{L}*|dubbelt|majoriteten)(?!\p{L})/giu,
  de: /(?<!\p{L})(hälfte|halb\p{L}*|drittel|viertel|verdoppel\p{L}*|doppelt|mehrheit)(?!\p{L})/giu,
  fr: /(?<!\p{L})(moitié|demi\p{L}*|tiers|quart|quarts|doublé\p{L}*|double|majorité)(?!\p{L})/giu,
  es: /(?<!\p{L})(mitad|medio|tercio\p{L}*|cuarto|cuartos|cuarta parte|duplic\p{L}*|doble|mayoría)(?!\p{L})/giu,
};

const near = (a, b) => Math.abs(a - b) <= 0.05 * Math.abs(b);

/** Fills one draft. Returns { text, used, errors }. */
export function fill(draft, story, lang) {
  const errors = [];
  const used = new Set();
  const filled = [];
  // A filled figure is swapped for a private-use character, so what is left can be searched for typed figures.
  const keep = (text) => String.fromCodePoint(0xf0000 + filled.push(text) - 1);

  let text = draft.replace(PLACEHOLDER, (whole, id, style, op, target, words) => {
    const fact = story.facts[id];
    if (!fact) return errors.push(`${whole}: no such fact`), whole;
    used.add(id);
    if (!op) {
      const out = format(fact, style, lang);
      if (out === null) return errors.push(`${whole}: "${style ?? "default"}" doesn't fit ${fact.unit} ${fact.value}`), "";
      return keep(out);
    }
    const [top, bottom = "1"] = target.split("/");
    const number = Number(top) / Number(bottom);
    // A share is stored as 0 to 100 and compared as a fraction with 1/3, or as it stands with 33.
    const value = fact.unit === "percent" && target.includes("/") ? fact.value / 100 : fact.value;
    const ok = typeof value === "number" && Number.isFinite(number)
      && { "~": near(value, number), "=": value === number, "<": value < number, ">": value > number }[op];
    if (!ok) errors.push(`${whole}: the fact is ${fact.value} ${fact.unit}`);
    for (const typed of words.match(/\d[\d.,\s\u00a0]*/g) ?? [])
      if (typed.replace(/\D/g, "") !== String(number)) errors.push(`${whole}: "${typed.trim()}" is not ${target}`);
    return keep(words);
  });
  if (/\{\{|\}\}/.test(text)) errors.push("a placeholder is not written correctly");

  let rest = text;
  for (const [, url] of rest.matchAll(/\]\(([^)]*)\)/g)) if (!story.links.includes(url)) errors.push(`link is not in the story: ${url}`);
  rest = rest.replace(/\]\([^)]*\)/g, "]");
  for (const [url] of rest.matchAll(/https?:\S+/g)) errors.push(`bare link: ${url}`);
  for (const literal of [...(story.literals ?? [])].sort((a, b) => b.length - a.length)) {
    const escaped = literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    rest = rest.replace(new RegExp(`(?<![\\p{L}\\d])${escaped}(?![\\p{L}\\d])`, "gu"), "");
  }
  rest = rest.replace(/^\s*\d+\. /gm, "");
  for (const typed of rest.match(/\S*\d\S*/g) ?? []) errors.push(`typed figure: "${typed}"`);
  for (const [word] of rest.matchAll(FRACTION[lang])) errors.push(`"${word}" states a figure: use a placeholder`);
  if (/[–—]/.test(rest)) errors.push("contains a dash (– or —)");

  text = text.replace(/[\u{f0000}-\u{ffffd}]/gu, (c) => filled[c.codePointAt(0) - 0xf0000]);
  return { text, used, errors };
}

const shape = (draft) => ({
  headings: (draft.match(/^#+ /gm) ?? []).map((h) => h.trim()).join(" "),
  "table rows": (draft.match(/^\|/gm) ?? []).length,
  links: [...draft.matchAll(/\]\(([^)]*)\)/g)].map((m) => m[1]).sort().join(" "),
});

/** Results that are correct in the source but look unlikely. A person clears them in story.cleared. */
export function doubts(story) {
  const out = story.blocked ? [`blocked: ${story.blocked}`] : [];
  for (const [id, fact] of Object.entries(story.facts)) {
    const add = (why) => story.cleared?.[id] || out.push(`${id}: ${why}`);
    if (typeof fact.previous === "number") {
      const ratio = fact.value / fact.previous;
      if (!(ratio >= 0.5 && ratio <= 2)) add(`${fact.value} against ${fact.previous} before`);
    }
    if (fact.largest && fact.largest.value / fact.value >= 0.1)
      add(`${fact.largest.name} alone is ${Math.round((fact.largest.value / fact.value) * 100)}% of it`);
  }
  return out;
}

/** Every way a page is likely to write a date. A yearly deadline is often written without the year. */
export function dateForms(iso, yearly = false) {
  const [year, month, day] = iso.split("-");
  const fact = { unit: "date", value: iso };
  return [
    iso,
    `${day}.${month}.${year}`,
    `${Number(day)}.${Number(month)}.${year}`,
    `${day}/${month}/${year}`,
    ...LANGUAGES.map((lang) => format(fact, "date", lang)),
    ...(yearly ? LANGUAGES.map((lang) => format(fact, "daymonth", lang)) : []),
  ].map((form) => form.toLowerCase());
}

async function confirmDeadlines(story) {
  const dates = Object.entries(story.facts).filter(([, fact]) => fact.confirmAt);
  const results = await Promise.all(dates.flatMap(([id, fact]) => [fact.confirmAt].flat().map(async (url) => {
    const forms = dateForms(fact.value, fact.yearly?.includes(url));
    try {
      const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; grant-registry)" }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) return `${id}: HTTP ${res.status} from ${url}`;
      const page = (await res.text()).replace(/&nbsp;|&#160;|\s+/g, " ").toLowerCase();
      return forms.some((form) => page.includes(form)) ? null : `${id}: ${fact.value} is not on ${url}`;
    } catch (err) {
      return `${id}: ${err.message} (${url})`;
    }
  })));
  return results.filter(Boolean);
}

/** Checks all language versions together. drafts = { en: "…", de: "…" } */
export function check(story, drafts) {
  const errors = [];
  const texts = {};
  if (!drafts.en) errors.push("en: missing");
  const versions = Object.entries(drafts).map(([lang, draft]) => {
    if (!LANGUAGES.includes(lang)) return errors.push(`${lang}: unknown language`), null;
    const result = fill(draft, story, lang);
    errors.push(...result.errors.map((e) => `${lang}: ${e}`));
    texts[lang] = result.text;
    return { lang, used: result.used, shape: shape(draft) };
  }).filter(Boolean);
  const en = versions.find((v) => v.lang === "en");
  for (const v of versions) {
    if (!en || v === en) continue;
    for (const id of en.used) if (!v.used.has(id)) errors.push(`${v.lang}: "${id}" is only in en`);
    for (const id of v.used) if (!en.used.has(id)) errors.push(`${v.lang}: "${id}" is not in en`);
    for (const key of Object.keys(v.shape)) if (v.shape[key] !== en.shape[key]) errors.push(`${v.lang}: ${key} differ from en`);
  }
  return { errors, holds: doubts(story), texts };
}

async function main([dir, ...flags]) {
  if (!dir) return console.error("usage: node check.mjs <story folder> [--live]"), 1;
  const story = JSON.parse(fs.readFileSync(path.join(dir, "story.json"), "utf8"));
  const drafts = {};
  for (const file of fs.readdirSync(dir)) {
    const lang = /^([a-z]{2})\.md$/.exec(file)?.[1];
    if (lang) drafts[lang] = fs.readFileSync(path.join(dir, file), "utf8");
  }
  const { errors, holds, texts } = check(story, drafts);
  for (const lang of story.languages) if (!drafts[lang]) errors.push(`${lang}: missing`);
  if (flags.includes("--live")) holds.push(...(await confirmDeadlines(story)));

  for (const e of errors) console.log(`FAIL  ${e}`);
  for (const h of holds) console.log(`HOLD  ${h}`);
  const out = path.join(dir, "out");
  fs.rmSync(out, { recursive: true, force: true });
  if (errors.length) return 1;
  fs.mkdirSync(out);
  for (const [lang, text] of Object.entries(texts)) fs.writeFileSync(path.join(out, `${lang}.md`), text);
  console.log(holds.length ? "HELD" : "PASSED", path.basename(path.resolve(dir)), Object.keys(texts).join(" "));
  return holds.length ? 2 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = await main(process.argv.slice(2));
