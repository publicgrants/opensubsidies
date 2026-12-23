# Registry refresh jobs

Fetches grants (calls and programs a company can apply for) and awards (grant
money given to companies) for whogotgrants.com. One job per country and feed,
14 in all. Code: `countries/<cc>.mjs`. Schedules: `.github/workflows/registry-<cc>-<feed>.yml`.

## Schedules (UTC)

| Country | Grants | Awards |
| --- | --- | --- |
| Norway | daily 04:10 | Mondays 01:10 |
| Sweden | daily 04:20 | Tuesdays 01:10 |
| United Kingdom | daily 04:30 | the 12th of each month, 01:10 |
| EU | daily 04:45 | the 5th of each month, 01:10 |
| Spain | daily 05:10 | Thursdays 01:10 |
| United States | daily 11:30 | Wednesdays 01:10 |
| Canada | Mondays 06:15 | Fridays 01:10 |

## Switching on

The schedules do nothing until all of this is in place:

1. An empty D1 database with `schema.sql` applied, then `../api/sql/search.sql`
   if the API is in use.
2. Repository variable `REGISTRY_DB_ID`: that database's id.
3. Repository secrets `CLOUDFLARE_API_TOKEN` (Account, D1, Edit) and `CLOUDFLARE_ACCOUNT_ID`.
4. One manual run per workflow with "Write to the database" ticked, to fill the tables.
5. Repository variable `REGISTRY_SCHEDULES` set to `on`. Any other value stops them all.

The US and Spanish awards jobs read a window of recent awards. For the history,
start them by hand once with an earlier `since` date, in steps if it is long.

## Old funders and calls

`import-catalog.mjs` brings in what the old OpenSubsidies catalog has and the
jobs don't: the funders with their type, city and map point, and about 9,600
closed EU calls. Most Horizon Europe awards lead to one of those calls through
`scheme_code`. Run it once, with a checkout of `publicgrants/grants-sources`:

```bash
node import-catalog.mjs ../../grants-sources          # check and report; writes nothing
node import-catalog.mjs ../../grants-sources --load   # also write to the database
```

It can run before or after the jobs, and again: rows that are already there are
left alone. Map points come from GeoNames (CC BY 4.0), which must be credited
where the map is shown. A city GeoNames doesn't list leaves the point empty.

## Trying a job

```bash
npm ci
npm test
node run.mjs US grants                  # fetch, check and report; writes nothing
node run.mjs US grants --out us.jsonl   # also save the rows to a file
```

## The data

`schema.sql` explains every column. Worth knowing:

- `scheme_code` ties awards to the call or programme they came from, for the EU,
  the US and Spain.
- `amount_eur` uses the European Central Bank's average for the award's year.
  The running year uses last year's average until its own is out in January.
- `recipient_key` is the same for a company in every source that gives its
  number. Without a number it is made from the name.
- Private persons and one-person businesses are left out before anything is
  written (`persons.mjs`). Every run reports how many awards that was.
- `recipients` has one row per company and is updated by every awards run,
  before the run is recorded in `refresh_runs`.
- `funders`, `funder_names`, `grant_texts` and the `funder_id` columns are not
  filled by these jobs.

## How the jobs learn

**From run to run, by themselves.** Every load writes a row to the logbook, the
table `run_log`, and the next run reads the earlier ones first (`journal.mjs`):

- After three good runs it knows what the source normally looks like. It stops
  before writing when rows, filled-in columns or typical amounts are far off.
- It asks a server more slowly after trouble, and faster again after five calm runs.
- A window reaches back to the last run that worked, so missed runs leave no gap.

A one-time run with a `since` date does not count as normal. When unusual data is
right, run the workflow with "Write although the data looks unusual": that run
becomes the new normal.

**From problem to problem, in writing.** `lessons/` says per country what went wrong,
what did not help, what works and what guards against it now. `REVIEW.md` is the
routine in which Claude goes through the logbook and the failures, repairs the job
and adds the lesson, as a pull request.

## When a run fails

The first failure opens an issue with the error, what the logbook knows about it and
the country's lessons. Later failures are added to it, and the first run that works
closes it.

A run writes only after the whole source has been read and checked. It stops,
and leaves the data as it was, when a source returns far fewer rows than usual,
when a column is missing, or when more than 20% of the known awards (50% for
grants) have disappeared from it.

If the connection to the database drops halfway, part of the changes are in.
Run the job again: it writes only what is still missing.

## Known gaps

- Sweden: grants from Vinnova only.
- United Kingdom: awards from Innovate UK only.
- Canada: the grants list is from July 2025 and has no deadlines.
- Spain: calls registered in the last 45 days, awards from the last 90.
- United States: awards arrive in USAspending months late.
- Norway: one-person businesses, associations and public bodies are left out by
  legal form. Recipients that are no longer in the company register are kept only
  with a legal form in their name, and have `recipient_type` unknown.
- People are recognised by their name in Canada, the EU data and the UK, which is
  not exact. A few small companies are lost, and sole traders whose business name
  has a trade in it ("Jane Example Painting") are kept.
- Canada: some departments report an agreement twice under different numbers.
  The clear cases are merged; perhaps 0.5% of the total is still counted twice.
- Australia is left out: GrantConnect blocks cloud servers.
- `sources.mjs` has no license for eight sources, because none has been
  established. Do not offer those rows as a download.
