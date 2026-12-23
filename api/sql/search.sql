-- What the API adds to registry/schema.sql. Additive: safe to apply again.

-- Keyword search over grants. The triggers keep it current, so the registry
-- loads don't need to know about it.
CREATE VIRTUAL TABLE IF NOT EXISTS grants_fts USING fts5(
  title, summary, funder,
  content='grants', content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS grants_fts_insert AFTER INSERT ON grants BEGIN
  INSERT INTO grants_fts(rowid, title, summary, funder) VALUES (new.rowid, new.title, new.summary, new.funder);
END;
CREATE TRIGGER IF NOT EXISTS grants_fts_delete AFTER DELETE ON grants BEGIN
  INSERT INTO grants_fts(grants_fts, rowid, title, summary, funder) VALUES ('delete', old.rowid, old.title, old.summary, old.funder);
END;
CREATE TRIGGER IF NOT EXISTS grants_fts_update AFTER UPDATE OF title, summary, funder ON grants BEGIN
  INSERT INTO grants_fts(grants_fts, rowid, title, summary, funder) VALUES ('delete', old.rowid, old.title, old.summary, old.funder);
  INSERT INTO grants_fts(rowid, title, summary, funder) VALUES (new.rowid, new.title, new.summary, new.funder);
END;

-- Which grants are in the vector index, and as of which version of the row.
CREATE TABLE IF NOT EXISTS grant_vectors (
  grant_id   TEXT PRIMARY KEY,
  vector_id  TEXT NOT NULL UNIQUE,
  fetched_at TEXT NOT NULL
);

-- Award lookups the registry's own indexes don't cover.
CREATE INDEX IF NOT EXISTS idx_awards_funder ON awards(funder, scheme, awarded_at);
CREATE INDEX IF NOT EXISTS idx_awards_country_amount ON awards(country, amount);
CREATE INDEX IF NOT EXISTS idx_awards_unnumbered ON awards(recipient) WHERE recipient_id IS NULL;

-- Award totals, rebuilt per country after each awards load. Statistics read
-- these, so a question about millions of awards costs a few rows.
CREATE TABLE IF NOT EXISTS award_totals (
  country  TEXT NOT NULL,
  source   TEXT NOT NULL,
  funder   TEXT NOT NULL,
  year     TEXT NOT NULL,      -- '' when the source gives no date
  currency TEXT NOT NULL,
  awards   INTEGER NOT NULL,
  amount   REAL NOT NULL,
  largest  REAL NOT NULL,
  PRIMARY KEY (country, source, funder, year, currency)
) WITHOUT ROWID;

-- The recipients that got most, per country.
CREATE TABLE IF NOT EXISTS top_recipients (
  country  TEXT NOT NULL,
  currency TEXT NOT NULL,
  ref      TEXT NOT NULL,
  name     TEXT NOT NULL,
  awards   INTEGER NOT NULL,
  amount   REAL NOT NULL,
  largest  REAL NOT NULL,
  PRIMARY KEY (country, currency, ref)
) WITHOUT ROWID;

-- Every recipient, funder and scheme name, for finding awards by name.
CREATE VIRTUAL TABLE IF NOT EXISTS award_names USING fts5(
  name,
  kind UNINDEXED,              -- recipient | funder | scheme
  country UNINDEXED,           -- as in awards.country
  ref UNINDEXED,               -- recipient: see recipientRef in src/refs.ts; scheme: its funder
  awards UNINDEXED,
  tokenize='unicode61 remove_diacritics 2'
);

-- The awards load each country's summaries were last built from.
CREATE TABLE IF NOT EXISTS summary_runs (
  country     TEXT PRIMARY KEY,
  finished_at TEXT NOT NULL
);
