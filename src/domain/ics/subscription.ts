import { encodeBase64Url } from "./base64url";

/** The Worker route that echoes the calendar back as text/calendar (worker/index.ts). */
export const ICS_ROUTE = "/ics";

/**
 * The whole calendar travels in the query string, so the URL grows with the number of
 * schedules. iOS and Cloudflare both cap URL length; stay well under either.
 */
export const MAX_SUBSCRIPTION_URL_CHARS = 14_000;

export interface SubscriptionUrls {
  /** Opens the iOS Calendar subscription sheet (works from a home-screen web app too). */
  webcal: string;
  /** The same feed over https, for Google Calendar's "從網址新增" or a desktop browser. */
  https: string;
  tooLong: boolean;
}

export function subscriptionUrls(ics: string, host: string): SubscriptionUrls {
  const path = `${ICS_ROUTE}?d=${encodeBase64Url(ics)}`;
  const https = `https://${host}${path}`;
  return { webcal: `webcal://${host}${path}`, https, tooLong: https.length > MAX_SUBSCRIPTION_URL_CHARS };
}

/** M3: the Worker builds the calendar from the household's synced schedules on every fetch. */
export function fixedSubscriptionUrls(host: string, token: string, petId?: string): SubscriptionUrls {
  const path = `${ICS_ROUTE}/${token}${petId ? `?pet=${encodeURIComponent(petId)}` : ""}`;
  return { webcal: `webcal://${host}${path}`, https: `https://${host}${path}`, tooLong: false };
}
