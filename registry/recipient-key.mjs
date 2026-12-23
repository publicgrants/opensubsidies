/**
 * One company, one key, whichever source the award comes from. The EU gives VAT
 * numbers, national registers the company number that is often inside them.
 * `country` is the recipient's country, not the funder's.
 */
const VAT_PREFIX = { GR: "EL" };

export function recipientKey(country, id, name) {
  const cc = country ?? "XX";
  const raw = String(id ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/\d/.test(raw)) return `name:${cc}:${fold(name)}`;
  if (cc === "NO") {
    const m = raw.match(/^(?:NO)?(\d{9})(?:MVA)?$/);
    if (m) return `NO:${m[1]}`;
  }
  if (cc === "SE") {
    const m = raw.match(/^(?:SE)?(\d{10})(?:01)?$/);
    if (m) return `SE:${m[1]}`;
  }
  // A British VAT number does not contain the company number, so keep them apart.
  if (cc === "GB" && /^GB\d{9}(\d{3})?$/.test(raw)) return `GB:VAT${raw.slice(2)}`;
  if (cc === "US") return `US:${raw}`; // a UEI can happen to start with US
  const prefix = VAT_PREFIX[cc] ?? cc;
  return `${cc}:${raw.startsWith(prefix) ? raw.slice(prefix.length) : raw}`;
}

/** Sources fill in "0", "999999999", "-" or "Unknown" when they have no number. */
export const realId = (id) => (/\d/.test(id ?? "") && !/^[\s0-]*$|^9+$/.test(id) ? id : null);

/** Letters and digits of any script, without accents or case. */
const fold = (s) =>
  String(s).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
