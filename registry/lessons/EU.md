# Lessons for the EU

- **2026-12-23. The portal's search can be very slow**: errors 500 and 504, and up to 60 seconds for one page. One run got
  nowhere in 21 minutes and was stopped, the next took 26 minutes and worked. Works: let it run, or start it again later.
  Nothing is written until everything has been read. Guard: every retry is now printed, so a slow run doesn't look stuck.
- **2026-12-23. Self-employed experts are listed as companies**, often surname first ("ROSSI MARIA"). Works: `isPerson()`.
- **2026-12-23. Budget codes in the funder names** come in several forms ("O.0.1 - ", "1.0.1OTH - "). Works: remove everything
  before the first dash when it has a digit. "DA/JU/EUI - " is part of the name.
- **2026-12-23. The portal lists twice as many open calls as there are.** About half have a deadline that has passed.
  Works: check the deadline and not only the status. Guard: `topic()`, with a test.
- **2026-12-23. An organisation can have several lines in one project.** Works: add them up to one award.
- **2026-12-23. Horizon is in both CORDIS and the Financial Transparency System.** Works: CORDIS only.
- **2026-12-23. The Transparency System's file for a year comes out the summer after.** Until then the run skips
  it, and must not conclude that its awards are gone. Guard: `OPTIONAL_SOURCES` in `journal.mjs`.
- **2026-12-23. CORDIS writes a few recipients' country as two** ("DE;HU"). Works: keep the first.
