/** Shared helpers: downloads, spreadsheets, text and dates. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";
import ExcelJS from "exceljs";

export const TODAY = new Date().toISOString().slice(0, 10);

export function daysAgo(n) {
  return new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Per server: requests, trouble (retries) and the pause between requests. The logbook keeps it. */
export const hosts = {};
const nextTurn = {};

/** @param pace  server → milliseconds between two requests, learned from earlier runs */
export function setPace(pace) {
  for (const [host, delay] of Object.entries(pace)) hosts[host] = { calls: 0, trouble: 0, delay };
}

async function turn(url) {
  const { host } = new URL(url);
  const entry = (hosts[host] ??= { calls: 0, trouble: 0, delay: 0 });
  entry.calls++;
  const wait = (nextTurn[host] ?? 0) - Date.now();
  nextTurn[host] = Date.now() + Math.max(wait, 0) + entry.delay;
  if (wait > 0) await sleep(wait);
  return entry;
}

/**
 * fetch() with retries. Client errors other than 429 fail at once. `read` turns
 * the response into the result, so that a bad or broken-off body is retried too.
 */
async function request(url, init = {}, { timeout = 120_000, attempts = 5 } = {}, read = (res) => res) {
  for (let attempt = 1; ; attempt++) {
    let error;
    const server = await turn(url);
    try {
      const res = await fetch(url, {
        ...init,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; grant-registry)", ...init.headers },
        signal: AbortSignal.timeout(timeout),
      });
      if (res.ok) return await read(res);
      error = new Error(`HTTP ${res.status} from ${url}`);
      if (res.status === 403) server.trouble++; // how some firewalls say "too fast"
      if (res.status < 500 && res.status !== 429) throw Object.assign(error, { final: true });
    } catch (err) {
      if (err.final) throw err;
      error = err;
    }
    server.trouble++;
    if (attempt === attempts) throw error;
    const pause = 3000 * 2 ** attempt;
    // Without this a slow source looks like a job that hangs.
    const { host, pathname } = new URL(url);
    console.error(`${host}${pathname}: ${error.message.replace(/ from https?:.*/, "")}. Attempt ${attempt + 1} of ${attempts} in ${pause / 1000} s.`);
    await sleep(pause);
  }
}

export function getJson(url, init, options) {
  return request(url, init, options, async (res) => {
    const body = await res.text();
    // Firewalls answer "slow down" with a web page and status 200.
    if (body.trimStart().startsWith("<")) throw new Error(`Got a web page instead of data from ${url}`);
    return JSON.parse(body);
  });
}

export function getText(url, init, options) {
  return request(url, init, options, (res) => res.text());
}

export function postJson(url, body, options) {
  return getJson(
    url,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    options,
  );
}

const WORK = fs.mkdtempSync(path.join(os.tmpdir(), "registry-"));
process.on("exit", () => fs.rmSync(WORK, { recursive: true, force: true }));

/** Download to a temporary file and return its path. */
export async function download(url, name, headers) {
  const file = path.join(WORK, name);
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await request(url, headers, { timeout: 30 * 60_000 });
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(file));
      return file;
    } catch (err) {
      if (err.final || attempt === 3) throw err;
      await sleep(5000 * attempt);
    }
  }
}

/** Stream one member of a zip archive (needs `unzip`, present on GitHub runners). */
export function unzipMember(file, member) {
  const child = spawn("unzip", ["-p", file, member], { stdio: ["ignore", "pipe", "inherit"] });
  child.on("close", (code) => {
    if (code) child.stdout.destroy(new Error(`unzip ${member} failed with code ${code}`));
  });
  return child.stdout;
}

/** Rows of the first sheet as objects keyed by the header row. */
export async function* sheetRows(file) {
  const book = new ExcelJS.stream.xlsx.WorkbookReader(file, {
    worksheets: "emit",
    sharedStrings: "cache",
    styles: "cache",
    hyperlinks: "ignore",
  });
  for await (const sheet of book) {
    let header = null;
    for await (const row of sheet) {
      const values = [];
      row.eachCell({ includeEmpty: true }, (cell, i) => (values[i - 1] = cellValue(cell.value)));
      if (!header) header = values.map((v) => String(v ?? "").replace(/’/g, "'").replace(/\s+/g, " ").trim());
      else yield Object.fromEntries(header.map((h, i) => [h, values[i] ?? null]));
    }
    return;
  }
}

function cellValue(v) {
  if (v && typeof v === "object" && !(v instanceof Date))
    return v.richText ? v.richText.map((t) => t.text).join("") : (v.text ?? v.result ?? null);
  return v;
}

/** Fails when a source has renamed a column we depend on. */
export function requireColumns(row, columns, source) {
  const missing = columns.filter((c) => !(c in row));
  if (missing.length) throw new Error(`${source}: columns missing: ${missing.join(", ")}`);
}

/** Run `fn` over items, a few at a time, in order. */
export async function* mapLimit(items, limit, fn) {
  for (let i = 0; i < items.length; i += limit) yield* await Promise.all(items.slice(i, i + limit).map(fn));
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", pound: "£", euro: "€",
  ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", bull: "•" };

function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? all;
    const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

/** HTML or plain text to one clean line. Null when nothing is left. */
export function text(value, max = Infinity) {
  if (value === null || value === undefined) return null;
  // Twice: several sources escape their HTML once more (&amp;lt;p&amp;gt;).
  const s = decode(decode(String(value)))
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?[a-z][^>]*>(?=[.,;:)!?])/gi, "")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/[\u0000-\u001f\u007f\s]+/g, " ")
    .trim();
  if (!s) return null;
  return s.length <= max ? s : `${s.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

/** A short summary for lists and the full text. D1 refuses rows that need a statement over 100 KB. */
export const prose = (value) => ({ summary: text(value, 600), description: paragraphs(value, 30_000) });

/** Like text(), but keeps the line breaks between paragraphs and list items. */
export function paragraphs(value, max = Infinity) {
  if (value === null || value === undefined) return null;
  const html = decode(decode(String(value))).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ");
  // In HTML a line break in the source is only a space.
  const lines = html
    .replace(/<(p|br|div|li)\b/i.test(html) ? /\s+/g : /<[^>]*>/g, (s) => s.replace(/\s+/g, " "))
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<br\b[^>]*>|<\/(p|div|li|ul|ol|h[1-6]|tr|table)>/gi, "\n")
    .split(/\r\n|\r|\n/)
    .map((line) => text(line))
    .filter((line) => line && line !== "-");
  const s = lines.join("\n");
  if (!s) return null;
  return s.length <= max ? s : `${s.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

/** A positive number, or null. Sources write "0" for "not stated". */
export function amount(value) {
  if (typeof value === "string") value = value.replace(/[^\d.-]/g, "");
  const n = Number(value);
  return value !== "" && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/** ISO date (YYYY-MM-DD) from a Date or an ISO-like string, else null. */
export function isoDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const m = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m && m[1] >= "1900" ? m[0] : null;
}

/** open / forthcoming / closed from the published dates. */
export function statusFromDates(opens, closes) {
  if (closes && closes < TODAY) return "closed";
  if (opens && opens > TODAY) return "forthcoming";
  return "open";
}

export function slug(s) {
  return String(s).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 90);
}

export function shortHash(...parts) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
}
