/**
 * A recipient's reference. Company numbers repeat between countries (Norway
 * and Canada both use nine digits), so the number alone is not enough:
 *
 *   NO:923609016          country and number
 *   name:Example Ltd      the source gives no number
 */
export type RecipientRef = { country: string; number: string } | { name: string };

const NAME = "name:";

/** A few source rows name two countries. The first counts. */
const COUNTRY_SQL = "ifnull(substr(recipient_country,1,2),'XX')";
/** The same rule in SQL, over a row of `awards`. */
export const NUMBERED_SQL = `${COUNTRY_SQL} || ':' || recipient_id`;
export const REF_SQL = `CASE WHEN recipient_id IS NULL THEN '${NAME}' || recipient ELSE ${NUMBERED_SQL} END`;

export function parseRef(ref: string): RecipientRef | null {
  if (ref.startsWith(NAME)) return ref.length > NAME.length ? { name: ref.slice(NAME.length) } : null;
  const match = /^([A-Za-z]{2}):\s*(\S.*)$/.exec(ref);
  return match ? { country: match[1]!.toUpperCase(), number: match[2]! } : null;
}

/** Condition on `awards` that uses its indexes. */
export function refCondition(ref: RecipientRef, bind: (value: unknown) => string): string {
  return "name" in ref
    ? `(recipient_id IS NULL AND recipient = ${bind(ref.name)})`
    : `(recipient_id = ${bind(ref.number)} AND ${COUNTRY_SQL} = ${bind(ref.country)})`;
}
