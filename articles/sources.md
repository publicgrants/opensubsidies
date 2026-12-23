# Known traps in the sources

Give the writer the section for each source in the story. Add a line whenever a new trap is found.

## cordis

- About 200 rows in `project.csv` have unescaped semicolons in `objective`. A plain CSV reader drops or shifts them.
- Use `netEcContribution`, and the year of `ecSignatureDate`. Money for the whole project counts in the year of signing.
- Grants signed late in a year are added in later files, so don't compare a part year with a full year in money. Compare shares.
- The region code `DE300` (Berlin) is also given to organisations based elsewhere, such as the German Aerospace Center in Cologne. Take German states from the postcode.
- The EIT bodies (EIT Food, EIT Health, EIT RawMaterials and others) sign plans for several years at once and pass money on to others. They lift the country they are registered in.
- imec in Belgium holds EUR 218 million for a chip design platform that serves all of Europe.
- National research bodies such as Fraunhofer, Max Planck and CNRS count at their head office.
- CORDIS writes `UK` and `EL` for the United Kingdom and Greece.
- UK organisations could not receive EU money from the 2021 to 2023 calls. Swiss organisations can from the 2025 calls onwards.

## swecris

- No reuse terms have been found. Set `blocked` until the Swedish Research Council has answered.
- The research institute RISE is counted as a company. Leave it out of company figures and say so.
- The full amount stands on the coordinating organisation, although partners may get part of it.
- `fundingYear` is the first year of funding, not the year of payment.

## usaspending

- The files mix grants with loans, contracts and direct payments. Use grants only.
- Recipient names count as Dun & Bradstreet data and may not be passed on in bulk.

## virkely (Norwegian schemes)

- Some schemes may be listed twice, so write "more than 50" and not the exact count.
- A deadline often has a time of day. Say it when the funder does.
