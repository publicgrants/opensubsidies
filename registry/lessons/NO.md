# Lessons for Norway

- **2026-12-23. One-person businesses (ENK) carry their owner's name**, 24,500 rows. Recipients the company register no
  longer knows are often closed ones. Works: leave out ENK, and keep unknown ones only with a legal form in the name (AS, DA, SA).
- **2026-12-23. Awards went to associations and public bodies too** (44,000 rows to associations alone).
  Støtteregisteret doesn't say what kind of organisation the recipient is.
  Works: look up the legal form in the company register. Guard: `NOT_COMPANY` in `countries/no.mjs`.
- **2026-12-23. Rows without a funder or a recipient name stopped the run.** A few exist in both registers.
  Works: skip them. Guard: the checks in `register()` and `innovasjonNorge()`.
- **2026-12-22. Innovasjon Norge's awards are in both registers**, and one award can be registered twice.
  Works: take them from Innovasjon Norge's own file only, and keep the latest registration of an award with the
  same case reference. A reference without a digit ("FLY") is shared by unrelated awards and can't be used.
- **2026-12-23. The list of open grants has no description.** Works: read it from each grant's own page,
  six at a time. It takes about two minutes for 500 grants.
