// SPIKE (throwaway): ways to hand an .ics to iOS Calendar without the share sheet.
// Which one works from a home-screen web app is decided on the phone.

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A1: data: URL in a new window (standalone apps open this in Safari). */
export function openIcsDataUrl(ics: string): boolean {
  const url = `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
  return window.open(url, "_blank") !== null;
}

/** A2: blob: URL in a new window. */
export function openIcsBlobUrl(ics: string): boolean {
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  return window.open(url, "_blank") !== null;
}

/** A3: data: URL by navigating the current page. */
export function navigateIcsDataUrl(ics: string): void {
  window.location.href = `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
}

/** B: webcal:// subscription through the Worker's /ics echo route. Returns the URL used. */
export function openWebcalSubscription(ics: string): string {
  const url = `webcal://${window.location.host}/ics?d=${toBase64Url(ics)}`;
  window.location.href = url;
  return url;
}
