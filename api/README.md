# Who Got Grants: API and MCP server

One small Cloudflare Worker that lets people and AI assistants search the registry in `../registry`. Read-only, open, no key.

| Address | What |
| --- | --- |
| `/api/v1/…` | JSON API |
| `/mcp` | MCP server (streamable HTTP, no login) with the same six questions as tools |
| `/api`, `/api.md` | Documentation, as a page and as Markdown |
| `/openapi.json` | OpenAPI description |

`src/questions.ts` lists the questions. The routes, the tools, the OpenAPI description and the documentation are all made from that list, so a new question is added there and nowhere else.

## Develop

```bash
pnpm install
pnpm typecheck
pnpm test
```

The tests fill an in-memory SQLite database through `registry/store.mjs`, so they also catch a registry change that breaks the API.

## Set up

The database, the vector index and its metadata indexes exist, in the Cloudflare account that has the whogotgrants.com zone. `wrangler.jsonc` points to them. To make them again from nothing:

```bash
pnpm wrangler d1 create whogotgrants-registry            # put the id in wrangler.jsonc
pnpm wrangler d1 execute whogotgrants-registry --remote --file ../registry/schema.sql
pnpm wrangler d1 execute whogotgrants-registry --remote --file sql/search.sql
pnpm wrangler vectorize create whogotgrants-grants --dimensions 1024 --metric cosine
pnpm wrangler vectorize create-metadata-index whogotgrants-grants --property-name country --type string
pnpm wrangler vectorize create-metadata-index whogotgrants-grants --property-name closes --type number
```

Create the metadata indexes before the first deploy. Vectorize leaves vectors that were added earlier out of filtered searches.

Apply `sql/search.sql` before the first registry load. Its triggers fill the keyword index as grants come in. If grants were loaded first, run `INSERT INTO grants_fts(grants_fts) VALUES('rebuild')` once.

Deploy with `pnpm deploy:worker`. The Worker has no address of its own. The site passes on `/api`, `/api.md`, `/api/*`, `/mcp` and `/openapi.json` to it through a service binding, with the original request, so the API is as public as the site is.

## How it stays current

The registry jobs know nothing about this Worker. A new row in `refresh_runs` tells it that a load is complete. Every ten minutes the Worker (`src/sync.ts`)

- rebuilds the totals and name lists of each country that has a newer awards load, and
- adds new and changed grants to the vector index, 1,000 at a time.

Without the AI and Vectorize bindings, or when they fail, search uses keywords only.

## Rules built in

- A search returns at most 1,000 rows. Some sources don't allow their records to be passed on in bulk, so there are no downloads here.
- Each record names its source and the source's license. Each answer has our own license (CC BY 4.0) and credit.
- 60 calls a minute per address. Claude's servers share addresses, so they have a limit of their own.
- Amounts are shown in their own currency and in euro (`amount_eur`, from the registry). Totals and comparisons use euro.
- Searches are not logged. Only errors are, so don't log addresses or parameters.
- Links point to `/grants/{id}` and `/recipients/{ref}` on the site. Keep those addresses, or change `src/config.ts`.
