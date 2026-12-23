# Lessons for Spain

- **2026-12-23. Funder names start with a level of government** ("ESTADO", "LOCAL") and sometimes repeat themselves.
  Works: remove the level and the repetition.
- **2026-12-23. The firewall answers "slow down" with a web page and status 200**, which looked like broken data.
  It happened when both Spanish jobs ran at once with four requests at a time.
  Works: treat a web page as "try again", wait, and make two requests at a time.
  Guard: `getJson()` in `lib.mjs`; the pace is also learned from run to run.
- **2026-12-23. The register holds about 7 million awards.** Reading all of it every week is not possible.
  Works: a window of the last 90 days in pages of 10,000.
