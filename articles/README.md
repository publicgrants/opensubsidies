# Article check for whogotgrants.com

Every article is written from a saved query. This folder makes sure the article says what the query found, in every language, before it is published. Nothing here publishes or schedules anything, and it needs no packages.

```bash
node check.mjs <story folder>          # fill in and check
node check.mjs <story folder> --live   # also look up each deadline on the funder's page
npm test
```

Exit code 0 means passed, 1 failed, and 2 held for a person to look at. The finished texts are written to `<story folder>/out/`, except when the check fails.

## A story folder

- `story.json` is written by the query, never by the writer.
- `en.md` and one file per other language (`no`, `sv`, `de`, `fr`, `es`) are the drafts.

```json
{
  "languages": ["en", "de"],
  "sources": ["cordis"],
  "facts": {
    "total": { "value": 1859100000, "unit": "EUR", "previous": 1450000000, "largest": { "name": "EIT Culture & Creativity", "value": 127500000 } },
    "share": { "value": 32.99, "unit": "percent" },
    "closes": { "value": "2027-01-15", "unit": "date", "confirmAt": ["https://funder.example/scheme"], "yearly": [] }
  },
  "links": ["https://cordis.europa.eu/"],
  "literals": ["2026", "20 November 2026", "20. November 2026"],
  "cleared": { "total": "why a person accepted this figure" },
  "blocked": "optional: why this story must not go out yet"
}
```

Units are `EUR GBP USD SEK NOK CAD CHF percent count date time`. `yearly` lists the pages that give the deadline without a year. `literals` are the dates and names with digits that a draft may contain as they stand.

## Placeholders

The writer never types a figure. The value and its local format are filled in.

| In the draft | English | German |
| --- | --- | --- |
| `{{total:bn2}}` | €1.86 billion | 1,86 Milliarden Euro |
| `{{total:m1-bare}}` (tables) | 1,859.1 | 1.859,1 |
| `{{total}}` | €1,859,100,000 | 1.859.100.000 Euro |
| `{{share:pct0}}` | 33% | 33 % |
| `{{share~1/3\|a third}}` | a third, if within 5% | |
| `{{schemes>50\|more than 50}}` | more than 50, if true (also `<` and `=`) | |

## What stops an article

It fails when:

- a figure or a word such as "half" is typed instead of filled in
- a placeholder names an unknown fact or claims something the fact doesn't support
- a link is not in the story
- the language versions differ in facts, headings, table rows or links
- a dash (– or —) is used

It is held when:

- a figure more than doubled or halved since `previous`
- one name (`largest`) is 10% or more of a sum
- a deadline is not on the funder's page
- the story is `blocked`

## What it can't see

The check can't tell whether the right fact stands next to the right words, whether a small number written as a word ("two countries") is right, or whether a sentence names a private person. The writer gets rules for these, and a person reads every article during the trial. [sources.md](sources.md) lists the known traps in each source, for the writer and the reader.
