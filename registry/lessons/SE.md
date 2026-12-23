# Lessons for Sweden

- **2026-12-23. Some company numbers were personal identity numbers**, which sole traders use. They would have been in
  page addresses. Works: the third digit is 0 or 1 for a person, 2 or more for a legal entity. Guard: `isPerson()`.
- **2026-12-23. Swecris answered 500 for one funder** (202100-2973) every time, so reading funder by funder
  never finished. Didn't work: trying again. Works: the full CSV export.
- **2026-12-23. Vinnova's calls since 2008 took longer than the time limit.**
  Works: only calls changed in the last two years, with a longer time limit.
- **Swecris' public token changes now and then.** A 401 or 403 most likely means that: the new one is on
  https://www.vr.se/english/swecris/swecris-api.html. Set it as the secret `SWECRIS_TOKEN`, no code change needed.
