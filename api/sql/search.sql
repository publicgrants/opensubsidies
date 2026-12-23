-- What the API adds to registry/schema.sql. Additive: safe to apply again.

-- Keyword search over grants. The triggers keep it current, so the registry
-- loads don't need to know about it.
CREATE VIRTUAL TABLE IF NOT EXISTS grants_fts USING fts5(
  title, summary, funder, description,
  content='grants', content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS grants_fts_insert AFTER INSERT ON grants BEGIN
  INSERT INTO grants_fts(rowid, title, summary, funder, description) VALUES (new.rowid, new.title, new.summary, new.funder, new.description);
END;
CREATE TRIGGER IF NOT EXISTS grants_fts_delete AFTER DELETE ON grants BEGIN
  INSERT INTO grants_fts(grants_fts, rowid, title, summary, funder, description)
  VALUES ('delete', old.rowid, old.title, old.summary, old.funder, old.description);
END;
CREATE TRIGGER IF NOT EXISTS grants_fts_update AFTER UPDATE OF title, summary, funder, description ON grants BEGIN
  INSERT INTO grants_fts(grants_fts, rowid, title, summary, funder, description)
  VALUES ('delete', old.rowid, old.title, old.summary, old.funder, old.description);
  INSERT INTO grants_fts(rowid, title, summary, funder, description) VALUES (new.rowid, new.title, new.summary, new.funder, new.description);
END;

-- Which grants are in the vector index, and as of which version of the row.
CREATE TABLE IF NOT EXISTS grant_vectors (
  grant_id   TEXT PRIMARY KEY,
  vector_id  TEXT NOT NULL UNIQUE,
  fetched_at TEXT NOT NULL
);

-- Award lookups the registry's own indexes don't cover.
CREATE INDEX IF NOT EXISTS idx_awards_funder ON awards(funder, scheme, awarded_at);
CREATE INDEX IF NOT EXISTS idx_awards_country_amount ON awards(country, amount_eur);
CREATE INDEX IF NOT EXISTS idx_recipients_amount ON recipients(amount_eur);

-- Award totals, rebuilt per country after each awards load. Statistics read
-- these, so a question about millions of awards costs a few rows.
CREATE TABLE IF NOT EXISTS award_totals (
  country     TEXT NOT NULL,
  source      TEXT NOT NULL,
  funder      TEXT NOT NULL,
  year        INTEGER NOT NULL,   -- 0 when the source gives no date
  currency    TEXT NOT NULL,
  awards      INTEGER NOT NULL,
  amount      REAL NOT NULL,
  amount_eur  REAL,               -- null for awards without a year
  largest_eur REAL,
  PRIMARY KEY (country, source, funder, year, currency)
) WITHOUT ROWID;

-- The recipients that got most of each country's money. The registry's own
-- recipients table adds up what they got from all countries.
CREATE TABLE IF NOT EXISTS top_recipients (
  country    TEXT NOT NULL,       -- as in awards.country
  ref        TEXT NOT NULL,       -- awards.recipient_key
  awards     INTEGER NOT NULL,
  amount_eur REAL NOT NULL,
  first_year INTEGER,
  last_year  INTEGER,
  PRIMARY KEY (country, ref)
) WITHOUT ROWID;

-- Every recipient, funder and scheme name, for finding awards by name.
CREATE VIRTUAL TABLE IF NOT EXISTS award_names USING fts5(
  name,
  number,                      -- the company number in a recipient's key
  kind UNINDEXED,              -- recipient | funder | scheme
  country UNINDEXED,           -- as in awards.country
  ref UNINDEXED,               -- recipient: awards.recipient_key; scheme: its funder
  awards UNINDEXED,
  tokenize='unicode61 remove_diacritics 2'
);

-- The awards load each country's summaries were last built from.
CREATE TABLE IF NOT EXISTS summary_runs (
  country     TEXT PRIMARY KEY,
  finished_at TEXT NOT NULL
);
