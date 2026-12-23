import { beforeEach, expect, test } from "vitest";
import { fuse } from "../src/grants";
import { callerKey } from "../src/limit";
import { sync } from "../src/sync";
import { award, fetchApi, grant, registry } from "./registry";

let r: Awaited<ReturnType<typeof registry>>;
beforeEach(async () => {
  r = await registry();
});

const titles = (body: { data: { title: string }[] }) => body.data.map((g) => g.title);

test("every answer carries the license, the credit and the source of each record", async () => {
  await r.load("grants", "GB", [grant("a")]);
  const { status, headers, body } = await r.get("/api/v1/grants");
  expect(status).toBe(200);
  expect(headers.get("access-control-allow-origin")).toBe("*");
  expect(body.attribution).toMatchObject({ name: "CC BY 4.0", homepage: "https://whogotgrants.com" });
  expect(body.data[0].source.name).toBeTruthy();
  expect(body.data[0].page).toBe("https://whogotgrants.com/grants/GB/ukri/a");
});

test("words find grants, accents don't matter, and an edited grant is found by its new text only", async () => {
  await r.load("grants", "GB", [grant("a", { title: "Støtte til havvind" }), grant("b", { title: "Battery recycling" })]);
  expect(titles((await r.get("/api/v1/grants?q=havvind")).body)).toEqual(["Støtte til havvind"]);
  expect(titles((await r.get("/api/v1/grants?q=grants+for+batteries+or+battery")).body)).toEqual(["Battery recycling"]);
  await r.load("grants", "GB", [grant("b", { title: "Clean ships" })], "2026-12-21T05:00:00.000Z");
  expect((await r.get("/api/v1/grants?q=battery")).body.data).toEqual([]);
  expect(titles((await r.get("/api/v1/grants?q=ships")).body)).toEqual(["Clean ships"]);
});

test("search input can't break the query", async () => {
  await r.load("grants", "GB", [grant("a")]);
  for (const q of ['"', "a AND", "NEAR(", "title:*", "';--", "()", "🙂", "%"])
    expect((await r.get(`/api/v1/grants?q=${encodeURIComponent(q)}`)).status, q).toBe(200);
});

test("dates decide the status, not the last refresh", async () => {
  await r.load("grants", "GB", [
    grant("past", { closes_at: "2020-01-01" }),
    grant("opened", { status: "forthcoming", opens_at: "2020-01-01" }),
    grant("later", { status: "forthcoming", opens_at: "2099-01-01" }),
  ]);
  expect(titles((await r.get("/api/v1/grants")).body)).toEqual(["Call opened"]);
  expect(titles((await r.get("/api/v1/grants?status=forthcoming")).body)).toEqual(["Call later"]);
  expect((await r.get("/api/v1/grants/GB/ukri/past")).body.data.status).toBe("closed");
});

test("one word of several counts less than what the grant is about", () => {
  const cars = ["car 1", "car 2", "car 3"];
  // Third by meaning, and without any of the words.
  const order = fuse({ ids: ["batteries", "ships", "ferry"], weight: 1 }, { ids: [], weight: 0.5 }, { ids: cars, weight: 0.5 });
  expect(order).toEqual(["batteries", "ships", "ferry", ...cars]);
});

test("meaning and words are combined, and search survives without the vector index", async () => {
  await r.load("grants", "GB", [grant("a", { title: "Ocean energy" }), grant("b", { title: "Offshore wind" })]);
  await r.load("grants", "EU", [grant("old", { source: "eu-portal", status: "closed", closes_at: "2020-01-01" })]);
  let scores = [0.6, 0.5, 0.4]; // the last is a grant about something else
  const index = new Map<string, { country: string; closes: number }>();
  r.env.AI = { run: async (_: string, { text }: { text: string[] }) => ({ data: text.map(() => [1]) }) } as never;
  r.env.VECTORS = {
    upsert: async (rows: { id: string; metadata: { country: string; closes: number } }[]) => rows.forEach((v) => index.set(v.id, v.metadata)),
    query: async (_: number[], { filter }: { filter: { closes: { $gte: number } } }) => ({
      matches: [...[...index].filter(([, v]) => v.closes >= filter.closes.$gte).map(([id]) => id), "other"].map((id, i) => ({ id, score: scores[i]! })),
    }),
  } as never;
  await sync(r.env);
  expect([...index.values()].map((v) => v.closes).sort()).toEqual([20200101, 20990301, 20990301]);
  expect(titles((await r.get("/api/v1/grants?q=wind")).body)).toEqual(["Offshore wind", "Ocean energy"]);

  const found = async (...given: number[]) => {
    scores = given;
    return (await r.get("/api/v1/grants?q=zzz")).body.data.length;
  };
  expect(await found(0.6, 0.48, 0.4)).toBe(2);
  expect(await found(0.6, 0.46, 0.4)).toBe(1);
  expect(await found(0.3, 0.3, 0.2)).toBe(0);

  // Nothing changed, so nothing is embedded again.
  r.env.AI = { run: async () => Promise.reject(new Error("down")) } as never;
  await sync(r.env);
  expect(titles((await r.get("/api/v1/grants?q=wind")).body)).toEqual(["Offshore wind"]);
});

test("grants say who can apply, and lead to the awards given under them", async () => {
  await r.load("grants", "EU", [
    grant("a", { source: "eu-portal", title: "For companies", scheme_code: "HORIZON-1", applicants: ["company"], description: "All about hydrogen valleys" }),
    grant("b", { source: "eu-portal", title: "For universities", applicants: ["research"] }),
    grant("c", { source: "eu-portal", title: "Does not say" }),
  ]);
  await r.load("awards", "EU", [award("1", { source: "cordis", scheme_code: "HORIZON-1", amount: 50, currency: "EUR" })]);
  await sync(r.env);
  expect(titles((await r.get("/api/v1/grants?applicant=company")).body)).toEqual(["For companies", "Does not say"]);
  expect(titles((await r.get("/api/v1/grants?q=hydrogen")).body)).toEqual(["For companies"]);
  const { data } = (await r.get("/api/v1/grants/EU/eu-portal/a")).body;
  expect(data).toMatchObject({ applicants: ["company"], description: "All about hydrogen valleys" });
  expect(data.awards).toEqual({ count: 1, amount_eur: 50, first_year: 2025, last_year: 2025 });
  expect((await r.get("/api/v1/awards?scheme_code=HORIZON-1")).body.data).toHaveLength(1);
});

test("awards are found by name, number and ref, and namesakes stay apart", async () => {
  await r.load("awards", "NO", [
    award("1"),
    award("2", { recipient: "Havkraft Nord AS", recipient_id: "987654321", amount: 5000 }),
    award("3", { recipient: "Havkraft Invest", recipient_id: null, amount: 70 }),
    award("4", { recipient: "Havkraft Scotland", recipient_id: "SC 123456", recipient_country: "GB" }),
  ]);
  await sync(r.env);
  const count = async (recipient: string) =>
    (await r.get(`/api/v1/awards?recipient=${encodeURIComponent(recipient)}`)).body.data.length;
  expect(await count("havkraft")).toBe(4);
  expect(await count("SC123456")).toBe(1);
  expect(await count("NO912345678MVA")).toBe(1);
  expect(await count("NO:NO912345678MVA")).toBe(1);
  expect(await count("912 345 678")).toBe(1);
  expect(await count("no:912345678")).toBe(1);
  expect(await count("name:NO:havkraft-invest")).toBe(1);

  const many = (await r.get("/api/v1/recipients/havkraft")).body;
  expect(many.data.found).toBe(false);
  expect(many.data.candidates).toHaveLength(4);
  for (const { ref } of many.data.candidates) expect((await r.get(`/api/v1/recipients/${encodeURIComponent(ref)}`)).body.data.ref).toBe(ref);
  expect((await r.get("/api/v1/recipients/Havkraft%20AS")).body.data.ref).toBe("NO:912345678");
  expect((await r.get("/api/v1/recipients/nobody")).status).toBe(404);
});

test("one company from two registers is one recipient, with a total in euro", async () => {
  await r.load("awards", "NO", [award("1"), award("2", { amount: 500, awarded_at: "2024" })]);
  await r.load("awards", "EU", [award("9", { source: "cordis", funder: "Horizon Europe", recipient_id: "NO912345678MVA", amount: 30, currency: "EUR" })]);
  await sync(r.env);
  const { data } = (await r.get("/api/v1/recipients/NO:912345678")).body;
  expect(data).toMatchObject({ awards: 3, amount_eur: 180, first_year: 2024, last_year: 2025 });
  expect(data.by_currency).toEqual([
    { currency: "NOK", awards: 2, amount: 1500, amount_eur: 150 },
    { currency: "EUR", awards: 1, amount: 30, amount_eur: 30 },
  ]);
  const worldwide = (await r.get("/api/v1/statistics?group_by=recipient")).body.data;
  expect(worldwide).toMatchObject([{ ref: "NO:912345678", amount_eur: 180 }]);
  const norwegianMoney = (await r.get("/api/v1/statistics?group_by=recipient&country=NO")).body.data;
  expect(norwegianMoney).toMatchObject([{ ref: "NO:912345678", amount_eur: 150 }]);
});

test("years include both ends, also for dates with only a year", async () => {
  await r.load("awards", "NO", [
    award("1", { awarded_at: "2023-12-31" }),
    award("2", { awarded_at: "2024" }),
    award("3", { awarded_at: "2025-12-31" }),
    award("4", { awarded_at: "2026-01-01" }),
  ]);
  await sync(r.env);
  const { data } = (await r.get("/api/v1/awards?country=NO&year_from=2024&year_to=2025")).body;
  expect(data.map((a: { date: string }) => a.date)).toEqual(["2025-12-31", "2024"]);
  const years = (await r.get("/api/v1/statistics?group_by=year&year_from=2024&year_to=2025")).body.data;
  expect(years.map((y: { year: number }) => y.year)).toEqual([2025, 2024]);
});

test("a funder is found in another form of its name", async () => {
  await r.load("awards", "NO", [award("1", { funder: "NORGES FORSKNINGSRÅD" })]);
  await sync(r.env);
  expect((await r.get("/api/v1/awards?funder=Forskningsr%C3%A5det")).body.data).toHaveLength(1);
  expect((await r.get("/api/v1/awards?funder=Vinnova")).body.notes[0]).toMatch(/No funder fits "Vinnova"/);
});

test("summaries follow each new load", async () => {
  await r.load("awards", "NO", [award("1")]);
  await sync(r.env);
  await r.load("awards", "NO", [award("1", { amount: 9 }), award("2", { recipient: "Ny AS", recipient_id: "911111111" })], "2026-12-21T05:00:00.000Z");
  await sync(r.env);
  expect((await r.get("/api/v1/statistics")).body.data).toEqual([
    { country: "NO", awards: 2, amount_eur: 100.9, largest_award_eur: 100, currency: "NOK", amount: 1009 },
  ]);
  expect((await r.get("/api/v1/statistics?group_by=recipient&country=NO")).body.data[0].name).toBe("Ny AS");
  expect((await r.get("/api/v1/statistics?group_by=funder&funder=enova")).body.data[0].amount).toBe(1009);
  expect((await r.get("/api/v1/coverage")).body.data.countries[0].awards).toMatchObject({ count: 2, first_year: 2025 });
});

test("a wrong question is answered with what to change", async () => {
  const cases: [string, number, RegExp][] = [
    ["/api/v1/grants?land=NO", 400, /Unknown parameter: land\. Use q, country/],
    ["/api/v1/grants?country=Norway", 400, /two-letter code/],
    ["/api/v1/grants?page=11&per_page=100", 400, /at most 1000 rows/],
    ["/api/v1/awards", 400, /at least one of/],
    ["/api/v1/statistics?group_by=recipient&year_from=2024", 400, /covers all funders and years/],
    ["/api/v1/grants/NO/none", 404, /No grant has the id/],
    ["/api/v1/grants/%E0%A4%A", 400, /not encoded correctly/],
    ["/api/v2", 404, /nothing at/],
  ];
  for (const [path, status, message] of cases) {
    const answer = await r.get(path);
    expect(answer.status, path).toBe(status);
    expect(answer.body.error.message, path).toMatch(message);
  }
  expect((await r.get("/api/v1/grants", { method: "DELETE" })).status).toBe(405);
});

test("too many calls are turned away, and Claude's servers have their own limit", async () => {
  const seen: string[] = [];
  const limiter = (name: string, success: boolean) => ({
    limit: async ({ key }: { key: string }) => (seen.push(`${name} ${key}`), { success }),
  });
  r.env.PUBLIC_LIMIT = limiter("public", false) as never;
  r.env.ASSISTANT_LIMIT = limiter("assistant", true) as never;
  const from = (ip: string) => r.get("/api/v1/grants", { headers: { "cf-connecting-ip": ip } });
  const refused = await from("203.0.113.7");
  expect(refused.status).toBe(429);
  expect(refused.headers.get("retry-after")).toBe("60");
  expect((await from("160.79.106.1")).status).toBe(200);
  expect((await from("160.79.112.1")).status).toBe(429);
  expect(seen).toEqual(["public 203.0.113.7", "assistant claude", "public 160.79.112.1"]);
  expect(callerKey("2001:db8::1")).toBe(callerKey("2001:0db8:0:0:ffff::2"));
  expect(callerKey("2001:db8:0:1::1")).not.toBe(callerKey("2001:db8::1"));
});

test("the documentation and the OpenAPI description cover every address", async () => {
  const spec = (await r.get("/openapi.json")).body;
  const markdown = await (await fetchApi(r.env, "/api.md")).text();
  expect(Object.keys(spec.paths)).toHaveLength(6);
  for (const path of Object.keys(spec.paths)) expect(markdown).toContain(path);
  expect(markdown).not.toMatch(/undefined|\[object/);
  const page = await fetchApi(r.env, "/api");
  expect(page.headers.get("content-type")).toMatch(/text\/html/);
  const forAgents = await fetchApi(r.env, "/api", { headers: { accept: "text/markdown" } });
  expect(await forAgents.text()).toBe(markdown);
});
