# Lessons for every country

What went wrong, what didn't help, what works, and what now guards against it.
Newest first. Add to this list whenever a job is fixed: see `../REVIEW.md`.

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
