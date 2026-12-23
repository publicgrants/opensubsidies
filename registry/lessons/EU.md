# Lessons for the EU

- **2026-12-23. The portal lists twice as many open calls as there are.** About half have a deadline that has passed.
  Works: check the deadline and not only the status. Guard: `topic()`, with a test.
- **2026-12-23. An organisation can have several lines in one project.** Works: add them up to one award.
- **2026-12-23. Horizon is in both CORDIS and the Financial Transparency System.** Works: CORDIS only.
- **2026-12-23. The Transparency System's file for a year comes out the summer after.** Until then the run skips
  it, and must not conclude that its awards are gone. Guard: `OPTIONAL_SOURCES` in `journal.mjs`.
- **2026-12-23. CORDIS writes a few recipients' country as two** ("DE;HU"). Works: keep the first.
