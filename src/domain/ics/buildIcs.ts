import { getDaysInMonth } from "date-fns";
import type { Pet, Schedule } from "@/data/types";
import { dayKey, fromDayKey } from "@/domain/time";

const CRLF = "\r\n";
const BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const DESCRIPTION = "打開寵物健康記錄打勾完成";
const MAX_OCTETS = 75;

/** RFC 5545 3.3.11 TEXT escaping. */
export function escapeText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** RFC 5545 3.1: fold at 75 octets with CRLF + space, always on a character boundary. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  let octets = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = parts.length === 0 ? MAX_OCTETS : MAX_OCTETS - 1; // continuation lines start with a space
    if (octets + n > limit) {
      parts.push(current);
      current = ch;
      octets = n;
    } else {
      current += ch;
      octets += n;
    }
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

function compactDay(key: string): string {
  return key.replace(/-/g, "");
}

/** Floating local time: no TZID, the calendar app applies the device zone. */
function localDateTime(key: string, time: string): string {
  return `${compactDay(key)}T${time.replace(":", "")}00`;
}

function utcStamp(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

interface IcsEvent {
  uid: string;
  summary: string;
  /** Full DTSTART property, parameters included. */
  dtstart: string;
  rrule?: string;
  alarm?: string;
  timed: boolean;
}

function firstWeekly(startDate: string, weekdays: number[]): string {
  const start = fromDayKey(startDate);
  for (let i = 0; i < 7; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    if (weekdays.includes(d.getDay())) return dayKey(d);
  }
  return startDate;
}

function firstMonthly(startDate: string, dayOfMonth: number): string {
  const start = fromDayKey(startDate);
  for (let m = 0; m < 2; m++) {
    const first = new Date(start.getFullYear(), start.getMonth() + m, 1);
    const d = new Date(first.getFullYear(), first.getMonth(), Math.min(dayOfMonth, getDaysInMonth(first)));
    if (d >= start) return dayKey(d);
  }
  return startDate;
}

function scheduleEvents(s: Schedule, pet: Pet): IcsEvent[] {
  if (!s.active) return [];
  if (s.endDate && s.endDate < s.startDate) return [];
  const until = s.endDate ? `;UNTIL=${compactDay(s.endDate)}T235959` : "";
  // 0 ("不提前") still alarms, at the event time: iOS shows nothing for an event without a VALARM.
  const alarm = `-PT${s.alertMinutesBefore}M`;
  const base = { summary: `${pet.name}:${s.title}`, alarm, timed: true };
  const uid = `${s.id}@pet-health`;
  const r = s.rule;
  switch (r.kind) {
    case "daily":
      return [...new Set(r.times)].sort().map((t, i) => ({ ...base, uid: `${s.id}-${i}@pet-health`, dtstart: `DTSTART:${localDateTime(s.startDate, t)}`, rrule: `FREQ=DAILY${until}` }));
    case "weekly": {
      const days = [...new Set(r.weekdays)].sort((a, b) => a - b);
      const first = firstWeekly(s.startDate, days);
      if (s.endDate && first > s.endDate) return [];
      return [{ ...base, uid, dtstart: `DTSTART:${localDateTime(first, r.time)}`, rrule: `FREQ=WEEKLY;BYDAY=${days.map((d) => BYDAY[d]).join(",")}${until}` }];
    }
    case "monthly": {
      // Days 29-31 do not exist in every month; "day n or the last day" keeps the app's clamp rule.
      const first = firstMonthly(s.startDate, r.dayOfMonth);
      if (s.endDate && first > s.endDate) return [];
      const byDay = r.dayOfMonth <= 28 ? `BYMONTHDAY=${r.dayOfMonth}` : `BYMONTHDAY=${r.dayOfMonth},-1;BYSETPOS=1`;
      return [{ ...base, uid, dtstart: `DTSTART:${localDateTime(first, r.time)}`, rrule: `FREQ=MONTHLY;${byDay}${until}` }];
    }
    case "interval":
      return [{ ...base, uid, dtstart: `DTSTART:${localDateTime(s.startDate, r.time)}`, rrule: `FREQ=DAILY;INTERVAL=${r.everyDays}${until}` }];
    case "once":
      if (r.date < s.startDate || (s.endDate && r.date > s.endDate)) return [];
      return [{ ...base, uid, dtstart: `DTSTART:${localDateTime(r.date, r.time)}` }];
  }
}

function anniversaryEvents(pet: Pet): IcsEvent[] {
  const ev = (id: string, title: string, date: string): IcsEvent => ({
    uid: `${pet.id}-${id}@pet-health`,
    summary: `${pet.name}:${title}`,
    dtstart: `DTSTART;VALUE=DATE:${compactDay(date)}`,
    rrule: "FREQ=YEARLY",
    alarm: "PT9H", // all-day events start at midnight; +9h = 09:00
    timed: false,
  });
  const out: IcsEvent[] = [];
  if (pet.birthday) out.push(ev("birthday", "生日", pet.birthday));
  if (pet.homecomingDate) out.push(ev("homecoming", "到家紀念日", pet.homecomingDate));
  for (const a of pet.anniversaries) if (a.remind) out.push(ev(`anniv-${a.id}`, a.name, a.date));
  return out;
}

function eventLines(e: IcsEvent, stamp: string): string[] {
  const lines = ["BEGIN:VEVENT", `UID:${e.uid}`, `DTSTAMP:${stamp}`, e.dtstart];
  if (e.timed) lines.push("DURATION:PT15M");
  lines.push(`SUMMARY:${escapeText(e.summary)}`, `DESCRIPTION:${escapeText(DESCRIPTION)}`);
  if (e.rrule) lines.push(`RRULE:${e.rrule}`);
  if (e.alarm) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(e.summary)}`, `TRIGGER:${e.alarm}`, "END:VALARM");
  lines.push("END:VEVENT");
  return lines;
}

/** All active schedules of the given pets plus their anniversaries, as one iCalendar file. */
export function buildIcs(input: { schedules: Schedule[]; pets: Pet[]; now: Date; calendarName?: string }): string {
  const petById = new Map(input.pets.map((p) => [p.id, p]));
  const stamp = utcStamp(input.now);
  const events: IcsEvent[] = [];
  for (const s of input.schedules) {
    const pet = petById.get(s.petId);
    if (pet) events.push(...scheduleEvents(s, pet));
  }
  for (const pet of input.pets) events.push(...anniversaryEvents(pet));
  // X-WR-CALNAME is what Calendar shows as the subscription's name.
  const header = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//pet-health//zh-TW", "CALSCALE:GREGORIAN"];
  if (input.calendarName) header.push(`X-WR-CALNAME:${escapeText(input.calendarName)}`);
  const lines = [...header, ...events.flatMap((e) => eventLines(e, stamp)), "END:VCALENDAR"];
  return lines.map(foldLine).join(CRLF) + CRLF;
}

export function icsFileName(now: Date): string {
  return `pet-health-${dayKey(now)}.ics`;
}
