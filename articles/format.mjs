/** Writes one fact the way each language writes it. */

const LOCALE = { en: "en-GB", no: "nb-NO", sv: "sv-SE", de: "de-DE", fr: "fr-FR", es: "es-ES" };
export const LANGUAGES = Object.keys(LOCALE);

// [singular, plural]. Spanish has no short word for 10^9 ("billón" is 10^12), so it counts in millions.
const SCALE = {
  en: { bn: ["billion", "billion"], m: ["million", "million"] },
  no: { bn: ["milliard", "milliarder"], m: ["million", "millioner"] },
  sv: { bn: ["miljard", "miljarder"], m: ["miljon", "miljoner"] },
  de: { bn: ["Milliarde", "Milliarden"], m: ["Million", "Millionen"] },
  fr: { bn: ["milliard", "milliards"], m: ["million", "millions"] },
  es: { m: ["millón", "millones"] },
};

const SYMBOL = { EUR: "€", GBP: "£", USD: "$", SEK: "SEK ", NOK: "NOK ", CAD: "CAD ", CHF: "CHF " };
const CURRENCY = {
  no: { EUR: "euro", GBP: "pund", USD: "dollar", SEK: "svenske kroner", NOK: "kroner", CAD: "kanadiske dollar", CHF: "sveitsiske franc" },
  sv: { EUR: "euro", GBP: "pund", USD: "dollar", SEK: "kronor", NOK: "norska kronor", CAD: "kanadensiska dollar", CHF: "schweiziska franc" },
  de: { EUR: "Euro", GBP: "Pfund", USD: "Dollar", SEK: "schwedische Kronen", NOK: "norwegische Kronen", CAD: "kanadische Dollar", CHF: "Schweizer Franken" },
  fr: { EUR: "euros", GBP: "livres", USD: "dollars", SEK: "couronnes suédoises", NOK: "couronnes norvégiennes", CAD: "dollars canadiens", CHF: "francs suisses" },
  es: { EUR: "euros", GBP: "libras", USD: "dólares", SEK: "coronas suecas", NOK: "coronas noruegas", CAD: "dólares canadienses", CHF: "francos suizos" },
};

export const isMoney = (unit) => unit in SYMBOL;

function number(value, decimals, lang) {
  return new Intl.NumberFormat(LOCALE[lang], {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: "always",
  }).format(value);
}

function money(fact, style, lang) {
  const match = /^(bn|m|full)(\d?)(-bare)?$/.exec(style);
  if (!match) return null;
  let [, scale, digits, bare] = match;
  if (scale === "full") {
    const amount = number(fact.value, 0, lang);
    if (bare) return amount;
    return lang === "en" ? SYMBOL[fact.unit] + amount : `${amount} ${CURRENCY[lang][fact.unit]}`;
  }
  let decimals = Number(digits || 0);
  if (scale === "bn" && lang === "es") {
    scale = "m";
    decimals = Math.max(0, decimals - 3);
  }
  const value = fact.value / (scale === "bn" ? 1e9 : 1e6);
  const amount = number(value, decimals, lang);
  if (bare) return amount;
  const rounded = Math.abs(Number(value.toFixed(decimals)));
  const singular = lang === "fr" ? rounded < 2 : rounded === 1;
  const word = SCALE[lang][scale][singular ? 0 : 1];
  if (lang === "en") return `${SYMBOL[fact.unit]}${amount} ${word}`;
  const currency = CURRENCY[lang][fact.unit];
  const of = lang === "es" ? "de " : lang === "fr" ? (/^[aeiou]/.test(currency) ? "d’" : "de ") : "";
  return `${amount} ${word} ${of}${currency}`;
}

function date(value, style, lang) {
  const parts = { date: { day: "numeric", month: "long", year: "numeric" }, daymonth: { day: "numeric", month: "long" }, year: { year: "numeric" } }[style];
  if (!parts || !/^\d{4}-\d\d-\d\d$/.test(value)) return null;
  return new Intl.DateTimeFormat(LOCALE[lang], { ...parts, timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
}

/** The fact as text, or null when the style doesn't fit the unit. */
export function format(fact, style, lang) {
  if (isMoney(fact.unit)) return money(fact, style ?? "full", lang);
  if (fact.unit === "percent") {
    const match = /^pct(\d)$/.exec(style ?? "pct0");
    if (!match) return null;
    return number(fact.value, Number(match[1]), lang) + (lang === "en" ? "%" : "\u00a0%");
  }
  if (fact.unit === "count") return style === undefined ? number(fact.value, 0, lang) : null;
  if (fact.unit === "date") return date(fact.value, style ?? "date", lang);
  if (fact.unit === "time") return style === undefined && /^\d\d:\d\d$/.test(fact.value) ? fact.value : null;
  return null;
}
