const ICS_HEADERS = {
  "Content-Type": "text/calendar; charset=utf-8",
  "Content-Disposition": 'inline; filename="pet-health.ics"',
  "Cache-Control": "no-store",
};

export function icsResponse(ics: string): Response {
  return new Response(ics, { headers: ICS_HEADERS });
}
