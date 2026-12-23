# Lessons for the United States

- **2026-12-23. "REDACTED DUE TO PII" looked like one large company** with 295 awards. Each is a person whose name is hidden.
  Works: leave them out, and "MISCELLANEOUS FOREIGN AWARDEES" too.
- **2026-12-23. Descriptions from Grants.gov have no paragraphs, and words run together** ("areresearch").
  The source is like that, also in its API. Nothing to fix here.
- **2026-12-23. USAspending is months behind.** In December the newest award was from 28 September, so a window of
  120 days was nearly empty. Works: 180 days, by action date so that changed sums are picked up too.
- **2026-12-23. One search stops at 10,000 awards.** Works: search one calendar year at a time.
