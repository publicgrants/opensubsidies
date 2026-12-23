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

1. A D1 database with the tables in `schema.sql`. They must not clash with
   tables that are already there: `CREATE TABLE IF NOT EXISTS` skips an
   existing `grants` table silently, and every load would then fail.
2. Repository variable `REGISTRY_DB_ID`: that database's id.
3. Repository secrets `CLOUDFLARE_API_TOKEN` (Account, D1, Edit) and `CLOUDFLARE_ACCOUNT_ID`.
4. One manual run per workflow with "Write to the database" ticked, to fill the tables.
5. Repository variable `REGISTRY_SCHEDULES` set to `on`. Any other value stops them all.

The US and Spanish awards jobs read a window of recent awards. For the history,
start them by hand once with an earlier `since` date, in steps if it is long.

## Trying a job

```bash
npm ci
npm test
node run.mjs US grants                  # fetch, check and report; writes nothing
node run.mjs US grants --out us.jsonl   # also save the rows to a file
```

## When a run fails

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
- Norway: awards go to anyone with an organisation number, so some recipients
  are associations or public bodies.
- Canada: some departments report an agreement twice under different numbers.
  The clear cases are merged; perhaps 0.5% of the total is still counted twice.
- Australia is left out: GrantConnect blocks cloud servers.
- `sources.mjs` has no license for eight sources, because none has been
  established. Do not offer those rows as a download.
