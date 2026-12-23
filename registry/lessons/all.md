# Lessons for every country

What went wrong, what didn't help, what works, and what now guards against it.
Newest first. Add to this list whenever a job is fixed: see `../REVIEW.md`.

- **2026-12-23. The first real load worked without errors from D1**: Norway, Sweden, the UK, the EU and the US, about
  290,000 rows. The slowest were the EU's grants (26 minutes, waiting for the portal) and Norway's awards (13 minutes).
- **2026-12-23. Private persons were among the companies**, as one-person businesses, as experts in EU projects and
  as "REDACTED DUE TO PII". The approved plan leaves people out of everything public. Didn't work: a company number as
  proof of a company, since sole traders have one in many countries. Works: the legal form where there is a register,
  the shape of the number in Sweden and Spain, and the name everywhere else. An unclear name without a number is left out.
  Guard: `isPerson()` in `persons.mjs`, with tests. If it leaves out a company, add the missing word to its lists.
- **2026-12-23. The word lists caught people as companies too.** "Georges" begins like "geothermal" and "Janet" ends in "net".
  Works: a given name never counts as part of a business word.
- **2026-12-23. A test run alongside another one gave half the picture.** Two jobs against
  the same source at the same time looked like a broken source. Works: one job per source at a time.
  Guard: the schedules of one country are at least hours apart.
- **2026-12-23. An empty company number is often written as a number.** `000000000`, `999999999`,
  `0`, `-` and `Unknown` merged hundreds of unrelated companies into one.
  Works: treat them as no number. Guard: `realId()` in `recipient-key.mjs`, with a test.
- **2026-12-23. The same company had two identities** when the EU gave a VAT number and the
  country a company number. Works: take the company number out of the VAT number where it is inside.
  Guard: `recipientKey()`, with a test. British VAT numbers do not contain it.
- **2026-08-14. The old daily job failed 68 times in two months and nobody noticed.** It could no longer
  read its source repository, and GitHub switched it off after 60 days without commits.
  Works: every failed run opens an issue, and every scheduled run restarts GitHub's 60-day clock.
  Guard: the last two steps of `registry-refresh.yml`.
