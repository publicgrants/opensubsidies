/**
 * European Central Bank yearly average rates. An award is converted at the
 * average of its own year, so a finished year's amounts never change.
 */
import { getText } from "./lib.mjs";

/** @returns Map of year → units of the currency per euro */
export async function loadRates(currency) {
  const csv = await getText(`https://data-api.ecb.europa.eu/service/data/EXR/A.${currency}.EUR.SP00.A?format=csvdata`);
  const [head, ...lines] = csv.trim().split("\n").map((l) => l.split(","));
  const [year, value] = [head.indexOf("TIME_PERIOD"), head.indexOf("OBS_VALUE")];
  const rates = new Map(lines.map((l) => [Number(l[year]), Number(l[value])]));
  if (rates.size < 20 || [...rates].some(([y, v]) => !(y > 1990 && v > 0))) throw new Error(`ECB: no usable rates for ${currency}`);
  return rates;
}

/** Null before 1999. The running year has no average yet and uses the latest one. */
export function toEuro(amount, currency, year, rates) {
  if (!year) return null;
  if (currency === "EUR") return amount;
  const known = rates.get(currency);
  if (!known) return null;
  const last = Math.max(...known.keys());
  const rate = known.get(Math.min(year, last));
  return rate ? Math.round((amount / rate) * 100) / 100 : null;
}
