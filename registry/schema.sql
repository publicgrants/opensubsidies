-- whogotgrants registry (Cloudflare D1). Additive: safe to apply again.
-- Rows are upserted and never bulk-deleted, so a failed run leaves the
-- previous data in place. `hash` lets an unchanged row skip the write.

CREATE TABLE IF NOT EXISTS grants (
  id          TEXT PRIMARY KEY,   -- {country}/{source}/{native id}
  country     TEXT NOT NULL,      -- jurisdiction of the funder: NO SE GB EU US ES CA
  source      TEXT NOT NULL,
  funder      TEXT NOT NULL,
  title       TEXT NOT NULL,
  summary     TEXT,
  url         TEXT,
  status      TEXT NOT NULL,      -- open | forthcoming | closed | unknown
  opens_at    TEXT,
  closes_at   TEXT,               -- also check this at read time: status is as of the last run
  currency    TEXT,
  min_amount  REAL,
  max_amount  REAL,
  budget      REAL,
  hash        TEXT NOT NULL,
  fetched_at  TEXT NOT NULL,      -- last run that changed the row
  seen_at     TEXT NOT NULL       -- last run that found it in the source
);
CREATE INDEX IF NOT EXISTS idx_grants_country_status ON grants(country, status, closes_at);

CREATE TABLE IF NOT EXISTS awards (
  id                TEXT PRIMARY KEY,
  country           TEXT NOT NULL, -- jurisdiction of the funder
  source            TEXT NOT NULL,
  funder            TEXT NOT NULL,
  scheme            TEXT,
  title             TEXT,
  recipient         TEXT NOT NULL,
  recipient_id      TEXT,          -- national company number, VAT number or UEI
  recipient_country TEXT,          -- ISO 3166-1 alpha-2
  amount            REAL NOT NULL,
  currency          TEXT NOT NULL,
  awarded_at        TEXT,          -- YYYY-MM-DD, or YYYY when only the year is published
  date_kind         TEXT NOT NULL, -- awarded | start | year: what awarded_at measures
  url               TEXT,
  hash              TEXT NOT NULL,
  fetched_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_awards_country_date ON awards(country, awarded_at);
CREATE INDEX IF NOT EXISTS idx_awards_recipient ON awards(recipient_id);

-- One row per completed run, so the site can say how fresh each country is.
CREATE TABLE IF NOT EXISTS refresh_runs (
  country      TEXT NOT NULL,
  feed         TEXT NOT NULL,      -- grants | awards
  finished_at  TEXT NOT NULL,
  fetched      INTEGER NOT NULL,
  changed      INTEGER NOT NULL,
  PRIMARY KEY (country, feed, finished_at)
);

-- Name and terms of each source, kept in step with sources.mjs by every run.
CREATE TABLE IF NOT EXISTS sources (
  source      TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  url         TEXT NOT NULL,
  license     TEXT,                -- null: no terms checked or found
  license_url TEXT,
  bulk        INTEGER NOT NULL     -- 1 = may be offered as a download
);
