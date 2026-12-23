# Lessons for Canada

- **2026-12-23. Changed agreements were counted several times**, about 4 billion dollars too much. Many departments
  give an amendment a new reference number. Didn't work: matching on the reference number.
  Works: matching on agreement number and recipient. Guard: `currentAgreements()`, with a test.
- **2026-12-23. The search API returned 998 awards without saying that more exist.** It gives 1,000 rows at most.
  Works: the full CSV file (2.5 GB, about three minutes).
- **2026-12-23. The grants list is an old file** (July 2025) without deadlines. Status is therefore unknown.
