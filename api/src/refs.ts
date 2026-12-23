// @ts-expect-error The registry jobs are plain JavaScript.
import { recipientKey } from "../../registry/recipient-key.mjs";

/**
 * A recipient's reference is awards.recipient_key:
 *
 *   NO:923609016             country and company number
 *   name:GB:example-ltd      the source gives no number
 *
 * Returns null when the text is something else, such as a name.
 */
export function parseRef(text: string): string | null {
  if (/^name:[A-Z]{2}:\S+$/.test(text)) return text;
  const match = /^([A-Za-z]{2}):\s*(\S*\d\S*)$/.exec(text);
  return match ? recipientKey(match[1]!.toUpperCase(), match[2], "") : null;
}

/**
 * People often have only the company number, and write it with other spaces and
 * dashes than the register. Returns the ways a key may hold it.
 */
export function companyNumbers(text: string): string[] {
  const number = text.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-Z]{0,3}\d{5,}[A-Z\d]{0,3}$/.test(number)) return [];
  // Two letters can be the country of a VAT number, or part of the number itself, as in Scotland's SC123456.
  const country = /^[A-Z]{2}(?=\d)/.exec(number)?.[0];
  return country ? [number, (recipientKey(country, number, "") as string).slice(3)] : [number];
}
