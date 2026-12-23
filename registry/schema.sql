-- whogotgrants registry (Cloudflare D1). Additive: safe to apply again.
-- Rows are upserted and never bulk-deleted, so a failed run leaves the
-- previous data in place. `hash` lets an unchanged row skip the write.

CREATE TABLE IF NOT EXISTS grants (
  id          TEXT PRIMARY KEY,   -- {country}/{source}/{native id}
  country     TEXT NOT NULL,      -- jurisdiction of the funder: NO SE GB EU US ES CA
  source      TEXT NOT NULL,
  funder      TEXT NOT NULL,
  funder_id   TEXT,               -- not filled by the jobs: for a later matching step
  scheme_code TEXT,               -- the source's own code: EU topic, US assistance listing, BDNS call
  title       TEXT NOT NULL,
  lang        TEXT,               -- ISO 639-1 language of title, summary and description
  summary     TEXT,               -- at most 600 characters, for lists
  description TEXT,               -- all the text the source's list gives
  applicants  TEXT,               -- JSON list: company | nonprofit | person | public | research. Null = not stated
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
CREATE INDEX IF NOT EXISTS idx_grants_code ON grants(scheme_code);

CREATE TABLE IF NOT EXISTS awards (
  id                TEXT PRIMARY KEY,
  country           TEXT NOT NULL, -- jurisdiction of the funder
  source            TEXT NOT NULL,
  funder            TEXT NOT NULL,
  funder_id         TEXT,          -- not filled by the jobs: for a later matching step
  scheme            TEXT,
  scheme_code       TEXT,          -- joins grants.scheme_code
  title             TEXT,
  recipient         TEXT NOT NULL,
  recipient_id      TEXT,          -- national company number, VAT number or UEI
  recipient_key     TEXT NOT NULL, -- one company, one key: see recipient-key.mjs
  recipient_type    TEXT NOT NULL, -- company, or unknown where the source can't tell
  recipient_country TEXT,          -- ISO 3166-1 alpha-2
  recipient_region  TEXT,          -- ISO 3166-2, for Norway and the US
  amount            REAL NOT NULL,
  currency          TEXT NOT NULL,
  amount_eur        REAL,          -- at fx_rates for award_year. Null when the year is unknown
  awarded_at        TEXT,          -- YYYY-MM-DD, or YYYY when only the year is published
  award_year        INTEGER,       -- the year in awarded_at
  date_kind         TEXT NOT NULL, -- awarded | start | year: what awarded_at measures
  url               TEXT,
  hash              TEXT NOT NULL,
  fetched_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_awards_country_date ON awards(country, awarded_at);
CREATE INDEX IF NOT EXISTS idx_awards_recipient ON awards(recipient_key, award_year);
CREATE INDEX IF NOT EXISTS idx_awards_code ON awards(scheme_code) WHERE scheme_code IS NOT NULL;

-- One row per company, kept in step with awards by every awards run.
CREATE TABLE IF NOT EXISTS recipients (
  key        TEXT PRIMARY KEY,     -- awards.recipient_key
  name       TEXT NOT NULL,        -- the spelling used most
  country    TEXT,
  type       TEXT NOT NULL,
  region     TEXT,
  awards     INTEGER NOT NULL,
  amount_eur REAL,
  first_year INTEGER,
  last_year  INTEGER
) WITHOUT ROWID;

-- European Central Bank yearly averages. The running year has none yet.
CREATE TABLE IF NOT EXISTS fx_rates (
  currency TEXT NOT NULL,
  year     INTEGER NOT NULL,
  per_eur  REAL NOT NULL,
  PRIMARY KEY (currency, year)
) WITHOUT ROWID;

-- One row per completed run, so the site can say how fresh each country is.
CREATE TABLE IF NOT EXISTS refresh_runs (
  country      TEXT NOT NULL,
  feed         TEXT NOT NULL,      -- grants | awards
  finished_at  TEXT NOT NULL,
  fetched      INTEGER NOT NULL,
  changed      INTEGER NOT NULL,
  PRIMARY KEY (country, feed, finished_at)
);

-- The logbook the jobs learn from: every load, also those that failed. See journal.mjs.
CREATE TABLE IF NOT EXISTS run_log (
  country    TEXT NOT NULL,
  feed       TEXT NOT NULL,
  started_at TEXT NOT NULL,
  seconds    INTEGER NOT NULL,
  outcome    TEXT NOT NULL,        -- ok | failed
  typical    INTEGER NOT NULL,     -- 0 = a one-time run back in time: says nothing about what is normal
  accepted   INTEGER NOT NULL,     -- 1 = someone confirmed that unusual data was right
  since      TEXT,                 -- start of the window, for sources that aren't read in full
  error      TEXT,
  stats      TEXT NOT NULL,        -- JSON, per source: rows, typical amount, how often each column is filled in
  hosts      TEXT NOT NULL,        -- JSON, per server: requests, trouble, pause between requests
  notes      TEXT NOT NULL,        -- JSON list: unusual, but no reason to stop
  PRIMARY KEY (country, feed, started_at)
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

-- The refresh jobs don't write the tables below: other steps fill them.
CREATE TABLE IF NOT EXISTS funders (
  id      TEXT PRIMARY KEY,        -- NO/InnovasjonNorge
  country TEXT NOT NULL,
  name    TEXT NOT NULL,
  name_en TEXT,
  type    TEXT,
  city    TEXT,
  region  TEXT,
  lat     REAL,
  lng     REAL,
  website TEXT
);
CREATE TABLE IF NOT EXISTS funder_names (          -- every spelling a source uses
  country   TEXT NOT NULL,
  name      TEXT NOT NULL,
  funder_id TEXT NOT NULL REFERENCES funders(id),
  PRIMARY KEY (country, name)
) WITHOUT ROWID;

-- Translations live apart from the loads, so a refresh never overwrites them.
CREATE TABLE IF NOT EXISTS grant_texts (
  grant_id    TEXT NOT NULL REFERENCES grants(id),
  lang        TEXT NOT NULL,
  title       TEXT NOT NULL,
  summary     TEXT,
  machine     INTEGER NOT NULL,    -- 1 = machine translated: say so wherever it is shown
  source_hash TEXT NOT NULL,       -- grants.hash it was made from; differs = out of date
  PRIMARY KEY (grant_id, lang)
) WITHOUT ROWID;
