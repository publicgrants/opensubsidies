/**
 * Private persons are never shown, so they are never stored either: not people
 * who got money in their own name, and not one-person businesses, which carry
 * the owner's name. Where a register says what the recipient is, its answer
 * counts. Elsewhere the number or the name has to tell. When that is unclear,
 * the row is left out: losing a small company is better than showing a person.
 */
import fs from "node:fs";

const fold = (s) => String(s).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[øœæßł]/g, (c) => ({ ø: "o", œ: "oe", æ: "ae", ß: "ss", ł: "l" })[c]);

const GIVEN_NAMES = new Set(
  fs.readFileSync(new URL("given-names.txt", import.meta.url), "utf8").split("\n").filter((l) => l && !l.startsWith("#")),
);
// Given names that are more often another word in the name of a business.
for (const word of ["america", "berlin", "delta", "etam", "france", "gaia", "general", "georgia", "ginger", "neo", "point", "royal", "true"])
  GIVEN_NAMES.delete(word);

/** Legal forms, written without dots. A person's name doesn't have one. */
const FORMS = new Set(`epe ets gbr mbh sac sec secs senc smba anonim anonimi anonymi anonymh ehf etaireia etairia ike ivs jdoo monoprosopi sirketi ab ae ag aktiebolag aktiebolaget aktiengesellschaft al ans aps as asa ba bv bvba cic co coop corp corporation cv da doo dooel
  ead eg enr eood ev gmbh hb inc incorporated kb kft kg ks lda lp llc llp ltd ltda ltee limited limitada limitee nuf nv oao od ohg oo ooo ood ou oy oyj
  plc pt pty pvt sa sae sagl sal sapa sarl sas sasu sat sau sc sca scarl sccl scl scop scp scrl se senc sencrl sia sicav sl slne slp slu smc snc soc societe sociedad
  societa sp spa spolka spol spj spzoo srl srls sro stichting uab ug ulc unip verein vof zoo zrt`.split(/\s+/));

/** Words that belong to a business or an institution, in the languages of the sources. */
const WORDS = new Set(`volvo pizza sushi window windows cleaning boutique kitchen bar organics grill dentistry physiotherapy vignoble coffee express optometry stables location alfa performance variety mart depot diagnostics
  insulation clothing cruises analytics breeders producer producers trucks viandes volaille environmental hydro sante unite epikoinonia erevnas anaptyxis epicheiris epicheirisi synetairistiki koinoniki finanziaria consorzio
  laboratorium haven transmission renewables forum finance climate sabiedriba ierobezotu preduzece univerzitet nokia ericsson abb tesla cockerill hytte turisthytte arena nettverket bedriftsnettverket landbruksradgiving destinasjon foreningen
  studio salon spa bakery cafe restaurant motel inn pharmacy dental veterinary landscaping plumbing roofing electric heating welding trucking towing daycare childcare fitness yoga brewery winery cidery orchard orchards greenhouse greenhouses ngo nhs academie affaires board camping computers contracting drift fylkeskommune harbour kommune lounge senter oil atomics audi bmw chevrolet coalition compagnie electrique garden gardens gm jaguar laboratoires mini observatory polestar
  register semiconductors son sons tribe univ vinfast academy adventures agence agency air airlines airways architects associates association asociacion associazione atelier authority auto
  automobile automobiles autos aviation band bakery bank boulangerie brands brethren brewery brewing building buildings bureau cabinet cafe canada
  canadian capital care cars centre center centro chamber chrysler city clinic club college colony commission committee communications community
  companies company compania concrete confederation construction constructions consortium consultancy consultants consulting consultores cooperative
  cooperativa coopérative council county creative dairy data dental design designs developments development digital distribution district dodge dynamics
  editions education electric electrical electronics empresa energia energie energies energy engineering enterprise enterprises entertainment entreprise
  entreprises environment equipment estate estates events explotaciones export fabrication farm farming farms federation ferme fermes festival film films
  financial fisheries fishing fondation food foods ford foundation fundacion gallery games garage garderie gestion global gmc greenhouse greenhouses
  group groupe grupo gulf health heating holding holdings home homes honda hospital hotel house housing hyundai imaging imports industrial
  industrie industries industry infiniti inn innovation innovations institut institute institution instituto instruments insurance interactive international
  investments jeep kia lab laboratories laboratory labs landscaping learning lexus library logistics machinery management manufacturing
  marina marine market marketing materials mazda mechanical media medical mercedes metal metals mining ministry mitsubishi mobility motor motors
  municipality museum music nation national network networks news nissan nursery office operations optical orchards organisation organization outfitters
  packaging painting paper partners partnership pesquera pesqueras pharma pharmacy photonics plastics plumbing polytechnic port power press printing
  prints productions products project projects properties property publications publishing radio ranch realty recherche records recycling region regional
  rental rentals research resort resources restaurant restaurants roofing safety salon school science sciences scientific seafood seafoods security service
  services servicios shop sistemas sociedad society software solar solutions station steel storage store stores studio studios subaru supplies supply
  surgery systems team tech technical technologies technology theatre theater therapeutics tourism tours town toyota trade trading training transport
  transports travel tribal trucking trust union universidad universitat universite university valley ventures veterinary village vineyard vineyards
  volkswagen water welding wind wine winery works workshop world`.split(/\s+/));
const PARTS = /^(aero|agri|agro|aqua|auto|bio|cyber|electro|eco|geo|hydro|medi|micro|nano|neuro|petro|robo|tele|thermo)\w{3,}|(soft|tech|tek|tekn\w+|tronic|tronics|logic|logics|ware|pharm|pharma|works|lab|labs|systems?|ology|ologies|net|media)$/;

// "S.R.L." is one word, "Co.Limited" is two.
const words = (name) => fold(name).replace(/(?<!\p{L})(\p{L})\.\s?(?=\p{L}(?!\p{L}))/gu, "$1").split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Does the name itself show that this is a business or an institution? One word alone doesn't point to a person either. */
export function namesOrganisation(name) {
  // "A/S", "S L" and "B V" are legal forms too.
  const all = words(String(name).replace(/\b([a-z])[/ ]([a-z])\b(?![^\s,.]*\p{L})/giu, "$1$2"));
  return all.length === 1 || all.some((w) => /\d/.test(w) || FORMS.has(w) || WORDS.has(w) || (PARTS.test(w) && !GIVEN_NAMES.has(w)));
}

const hasLegalForm = (name) => words(name).some((w) => FORMS.has(w));

/** Two or more words with a given name among them, and nothing that shows a business. */
export function looksLikePerson(name) {
  const all = words(name).filter((w) => w.length > 1 && w !== "and" && w !== "et");
  return all.length >= 2 && all.length <= 8 && !namesOrganisation(name) && all.some((w) => GIVEN_NAMES.has(w));
}

const TOO_MUCH_FOR_ONE_PERSON = 2_000_000; // euro

/** @param award  a finished record, see toRecord() in store.mjs */
export function isPerson({ source, recipient: name, recipient_id, recipient_type, recipient_country: country, amount_eur }) {
  if (/^redacted/i.test(name)) return true; // how the US hides a person's name
  const id = (recipient_id ?? "").replace(/[^A-Z\d]/gi, "").toUpperCase();
  // Sole traders in Sweden use their personal number. Its third digit is that of a month, in a company number it is 2 or more.
  if (country === "SE" && /^\d{10}$/.test(id)) return id[2] < "2";
  // A Spanish tax number starts with a digit or one of these letters for people, with another letter for companies.
  if (country === "ES" && /^[A-Z\d]{9}$/.test(id)) return /^[\dKLMXYZ]/.test(id);
  // countries/no.mjs looks everyone up in the company register. The unknown ones are often closed one-person businesses.
  if (source === "stotteregisteret" || source === "innovasjon-norge") return recipient_type === "unknown" && !hasLegalForm(name);
  if (amount_eur > TOO_MUCH_FOR_ONE_PERSON || namesOrganisation(name)) return false;
  if (!id) return true;
  if (source === "innovate-uk") return false; // a number from Companies House
  // Canadian sole traders have business numbers like everyone else, and names from all over the world.
  return looksLikePerson(name) || (country === "CA" && words(name).length <= 3);
}
