import { LICENSE, SITE } from "./config";

/** Something the caller can fix. The message is shown to them. */
export class RequestError extends Error {
  constructor(readonly status: 400 | 404 | 405 | 429, readonly code: string, message: string) {
    super(message);
  }
}

export interface Paging {
  page: number;
  per_page: number;
  has_more: boolean;
}

export interface Answer<T> {
  data: T;
  paging?: Paging;
  /** What the reader must know to use the figures correctly. */
  notes?: string[];
  attribution: typeof LICENSE & { homepage: string };
}

export function answer<T>(data: T, extra: { paging?: Paging; notes?: string[] } = {}): Answer<T> {
  return {
    data,
    ...(extra.paging && { paging: extra.paging }),
    ...(extra.notes?.length && { notes: extra.notes }),
    attribution: { ...LICENSE, homepage: SITE },
  };
}

export const EURO_NOTE =
  "amount_eur is converted at the European Central Bank's average rate for the year of the award. Awards without a year have none and are left out of totals in euro.";

export interface SourceRow {
  source_name: string | null;
  source_url: string | null;
  source_license: string | null;
  source_license_url: string | null;
}

export const SOURCE_COLUMNS =
  "s.name AS source_name, s.url AS source_url, s.license AS source_license, s.license_url AS source_license_url";

/** Where a record comes from. Our license covers the collection; the record keeps its source's terms. */
export const sourceOf = (row: SourceRow) => ({
  name: row.source_name,
  url: row.source_url,
  license: row.source_license,
  license_url: row.source_license_url,
});
