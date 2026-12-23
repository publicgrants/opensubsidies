/**
 * Spain, from BDNS, the register every public body in the country reports to.
 * Grants: calls that businesses can apply for.
 * Awards: the state-aid part of the register, subsidies to companies only.
 * It holds about 7 million awards, so each run reads a recent window. The
 * operator asks for moderate use of the API: requests are few and large.
 */
import { TODAY, amount, getJson, isoDate, mapLimit, prose, statusFromDates, text } from "../lib.mjs";

const API = "https://www.infosubvenciones.es/bdnstrans/api";
const PORTAL = "https://www.infosubvenciones.es/bdnstrans/GE/es";
const dmy = (iso) => iso.split("-").reverse().join("/");

async function* pages(kind, since, pageSize, extra = "") {
  const query = `vpd=GE&fechaDesde=${dmy(since)}&fechaHasta=${dmy(TODAY)}&pageSize=${pageSize}${extra}`;
  let read = 0;
  for (let page = 0; ; page++) {
    const res = await getJson(`${API}/${kind}/busqueda?${query}&page=${page}`, {}, { timeout: 300_000 });
    yield* res.content;
    read += res.content.length;
    if (res.last || !res.content.length) {
      if (read < res.totalElements * 0.99) throw new Error(`BDNS ${kind}: read ${read} of ${res.totalElements}`);
      return;
    }
  }
}

/** Who can apply, from the register's own (long) descriptions of the four groups. */
export function applicants(groups) {
  return (groups ?? []).flatMap(({ descripcion: d }) => {
    if (/^(PYME|GRAN EMPRESA)/i.test(d)) return ["company"];
    if (/^PERSONAS F.SICAS QUE NO/i.test(d)) return ["person"];
    if (/^PERSONAS JUR.DICAS QUE NO/i.test(d)) return ["nonprofit", "public"];
    return [];
  });
}

const organ = (o) => text([...new Set([o.nivel3, o.nivel2])].filter(Boolean).join(", "));

async function* grants({ since }) {
  // 3 = small businesses and self-employed, 4 = large companies.
  const calls = [];
  for await (const c of pages("convocatorias", since, 1000, "&tiposBeneficiario=3,4")) calls.push(c.numeroConvocatoria);
  const details = mapLimit(calls, 2, (n) => getJson(`${API}/convocatorias?vpd=GE&numConv=${n}`));
  for await (const c of details) {
    // "Instrumental" is money given directly to one named recipient.
    if (/instrumental/i.test(c.tipoConvocatoria ?? "")) continue;
    const opens = isoDate(c.fechaInicioSolicitud);
    const closes = isoDate(c.fechaFinSolicitud);
    if (closes ? closes < TODAY : !c.abierto) continue;
    yield {
      native: c.codigoBDNS,
      source: "bdns",
      funder: organ(c.organo),
      scheme_code: c.codigoBDNS,
      title: text(c.descripcion),
      lang: "es",
      ...prose([c.descripcionFinalidad, c.descripcionBasesReguladoras].filter(Boolean).join(". ")),
      applicants: applicants(c.tiposBeneficiarios),
      url: `${PORTAL}/convocatoria/${c.codigoBDNS}`,
      status: statusFromDates(opens, closes),
      opens_at: opens,
      closes_at: closes,
      currency: "EUR",
      min_amount: null,
      max_amount: null,
      budget: amount(c.presupuestoTotal),
    };
  }
}

/** "B17637828 - PORINOX SL" → [tax id, name]. Null for people and public bodies. */
export function company(beneficiary) {
  // The first letter of a Spanish tax id is the legal form.
  const m = String(beneficiary ?? "").match(/^([ABCDFJNUVW]\d{7}[0-9A-J])\s*-?\s*(.+)$/);
  return m ? [m[1], text(m[2])] : null;
}

async function* awards({ since }) {
  for await (const a of pages("ayudasestado", since, 10_000)) {
    const who = company(a.beneficiario);
    const value = amount(a.importe);
    if (!who || !value || !/^SUBVENCI/i.test(a.instrumento ?? "")) continue;
    yield {
      native: a.codConcesion,
      source: "bdns",
      // Without the level of government in front, and without a body named twice.
      funder: text(a.convocante?.replace(/^(ESTADO|AUTONOMICA|LOCAL|OTROS)\s+/, "").trim().replace(/^(.+)\s+\1$/, "$1")),
      scheme: text(a.convocatoria, 300),
      scheme_code: a.numeroConvocatoria ? String(a.numeroConvocatoria) : null,
      title: null,
      recipient: who[1],
      recipient_id: who[0],
      recipient_country: who[0][0] === "N" ? null : "ES", // N = foreign company
      amount: value,
      currency: "EUR",
      awarded_at: isoDate(a.fechaConcesion),
      url: `${PORTAL}/convocatoria/${a.numeroConvocatoria}`,
    };
  }
}

export default {
  grants: { run: grants, windowDays: 45, min: 20 },
  awards: { run: awards, windowDays: 90, min: 1000 },
};
