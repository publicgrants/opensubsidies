const COMMON = new Set(
  ("a an and any are for from in is of on open or the to what which who with grant grants funding call calls " +
    "av de del den der det di du el en er et for från fra för i la le les los med och og på som til till und van von y").split(" "),
);

function words(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 16);
}

const quote = (word: string) => (word.length > 3 ? `"${word}"*` : `"${word}"`);

/** The words that say what a description or question is about, any of them or all. */
export function tellingWords(text: string, join: "OR" | "AND"): string | null {
  const all = words(text);
  const telling = all.filter((w) => w.length > 1 && !COMMON.has(w));
  const used = telling.length ? telling : all;
  return used.length ? used.map(quote).join(` ${join} `) : null;
}

/**
 * All of the words. For names. `loose` drops the last two letters of long
 * words, so that "Forskningsrådet" also finds "Norges forskningsråd".
 */
export function allWords(text: string, loose = false): string | null {
  const all = words(text).map((word) => (loose && word.length > 7 ? word.slice(0, -2) : word));
  return all.length ? all.map(quote).join(" AND ") : null;
}
