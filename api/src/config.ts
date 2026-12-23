export const SITE = "https://whogotgrants.com";
export const VERSION = "1.0.0";
export const CONTACT = `${SITE}/contact`;

export const LICENSE = {
  name: "CC BY 4.0",
  url: "https://creativecommons.org/licenses/by/4.0/",
  credit: "Data: Who Got Grants (whogotgrants.com), CC BY 4.0",
};

/** Public pages. The site must keep these addresses. */
const path = (id: string) => id.split("/").map(encodeURIComponent).join("/");
export const grantPage = (id: string) => `${SITE}/grants/${path(id)}`;
export const recipientPage = (ref: string) => `${SITE}/recipients/${encodeURIComponent(ref).replaceAll("%3A", ":")}`;

/** A search returns at most this many rows in all. Larger sets belong in downloads. */
export const MAX_ROWS = 1000;
export const MAX_PER_PAGE = 100;
