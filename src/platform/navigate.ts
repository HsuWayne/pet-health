/** Full-page navigation (OAuth redirects); kept here so stores stay testable. */
export function assignLocation(url: string): void {
  window.location.assign(url);
}
