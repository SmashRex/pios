import { config } from "../../config.js";

export type TimeWindowResolution = {
  label: string;
  since: Date;
  until: Date;
  hours: number;
  timeZone: string;
  ambiguous: boolean;
  clarification?: string;
};

type LocalDateParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Sunday .. 6 = Saturday
};

const WEEKDAY_MAP: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const SHORT_WEEKDAY_TO_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getLocalParts(date: Date, timeZone: string): LocalDateParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
    weekday: SHORT_WEEKDAY_TO_INDEX[map.weekday ?? "Sun"] ?? 0,
  };
}

function localMidnightToInstant(
  year: number,
  month: number,
  day: number,
  timeZone: string
): Date {
  const targetWallTime = Date.UTC(year, month - 1, day, 0, 0, 0);
  let candidate = targetWallTime;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const observed = getLocalParts(new Date(candidate), timeZone);
    const observedWallTime = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second
    );
    const diff = targetWallTime - observedWallTime;
    if (diff === 0) return new Date(candidate);
    candidate += diff;
  }

  return new Date(candidate);
}

function addDays(
  year: number,
  month: number,
  day: number,
  deltaDays: number
): { year: number; month: number; day: number } {
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

const MAX_HOURS = 24 * 30; // 30 days cap for stored-news lookups

function clampHours(hours: number): number {
  return Math.max(1, Math.min(MAX_HOURS, Math.round(hours)));
}

/**
 * Resolves natural-language time expressions using the owner's configured timezone.
 * Returns null if no time expression is present in the text.
 */
export function resolveTimeWindow(
  text: string,
  now: Date = new Date(),
  timeZone: string = config.OWNER_TIME_ZONE || "Africa/Lagos"
): TimeWindowResolution | null {
  const lower = text.toLowerCase();

  // Explicit hours: "last 48 hours", "past 12 hrs", "24h"
  const hoursMatch = /\b(?:last|past|over the (?:last|past))?\s*(\d{1,3})\s*(?:hours?|hrs?|h)\b/.exec(lower);
  if (hoursMatch && (hoursMatch[0].includes("last") || hoursMatch[0].includes("past") || /\b\d{1,3}\s*(?:hours?|hrs?|h)\b/.test(lower))) {
    const rawHours = Number(hoursMatch[1]);
    if (Number.isFinite(rawHours) && rawHours > 0) {
      const hours = clampHours(rawHours);
      return {
        label: `last ${hours} hour${hours === 1 ? "" : "s"}`,
        since: new Date(now.getTime() - hours * 3_600_000),
        until: now,
        hours,
        timeZone,
        ambiguous: false,
      };
    }
  }

  // Explicit days: "last 3 days", "past three days", "last 5 days"
  const spelledDays: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    ten: 10,
    fourteen: 14,
  };
  const daysMatch = /\b(?:last|past|previous|over the (?:last|past))\s+(\d{1,2}|one|two|three|four|five|six|seven|ten|fourteen)\s+days?\b/.exec(lower);
  if (daysMatch) {
    const raw = daysMatch[1]!;
    const days = spelledDays[raw] ?? Number(raw);
    if (Number.isFinite(days) && days > 0) {
      const hours = clampHours(days * 24);
      return {
        label: `last ${days} day${days === 1 ? "" : "s"}`,
        since: new Date(now.getTime() - hours * 3_600_000),
        until: now,
        hours,
        timeZone,
        ambiguous: false,
      };
    }
  }

  // "since Monday" / "since last Friday"
  const sinceDayMatch = /\bsince\s+(?:last\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)\b/.exec(lower);
  if (sinceDayMatch) {
    const targetWeekday = WEEKDAY_MAP[sinceDayMatch[1]!]!;
    const local = getLocalParts(now, timeZone);
    let delta = local.weekday - targetWeekday;
    if (delta < 0) delta += 7;
    if (delta === 0 && /\bsince\s+last\b/.test(lower)) delta = 7;
    const startParts = addDays(local.year, local.month, local.day, -delta);
    const since = localMidnightToInstant(startParts.year, startParts.month, startParts.day, timeZone);
    const hours = clampHours((now.getTime() - since.getTime()) / 3_600_000);
    const displayDay = sinceDayMatch[1]!.charAt(0).toUpperCase() + sinceDayMatch[1]!.slice(1);
    return {
      label: `since ${displayDay} (${timeZone})`,
      since,
      until: now,
      hours,
      timeZone,
      ambiguous: false,
    };
  }

  // "yesterday" in owner's local timezone
  if (/\byesterday(?:'s)?\b/.test(lower)) {
    const local = getLocalParts(now, timeZone);
    const startToday = localMidnightToInstant(local.year, local.month, local.day, timeZone);
    const yesterdayParts = addDays(local.year, local.month, local.day, -1);
    const startYesterday = localMidnightToInstant(
      yesterdayParts.year,
      yesterdayParts.month,
      yesterdayParts.day,
      timeZone
    );
    const hours = clampHours((startToday.getTime() - startYesterday.getTime()) / 3_600_000);
    return {
      label: `yesterday (${timeZone})`,
      since: startYesterday,
      until: startToday,
      hours,
      timeZone,
      ambiguous: false,
    };
  }

  // "this week" / "past week" / "last week"
  if (/\b(?:this|past|last)\s+week\b|\bweekly\b/.test(lower)) {
    if (/\bcalendar\s+week\b/.test(lower)) {
      const local = getLocalParts(now, timeZone);
      const offsetFromMonday = (local.weekday + 6) % 7;
      const mondayParts = addDays(local.year, local.month, local.day, -offsetFromMonday);
      const since = localMidnightToInstant(
        mondayParts.year,
        mondayParts.month,
        mondayParts.day,
        timeZone
      );
      const hours = clampHours((now.getTime() - since.getTime()) / 3_600_000);
      return {
        label: `this calendar week (since Monday, ${timeZone})`,
        since,
        until: now,
        hours,
        timeZone,
        ambiguous: false,
      };
    }

    const hours = 7 * 24;
    return {
      label: "last 7 days",
      since: new Date(now.getTime() - hours * 3_600_000),
      until: now,
      hours,
      timeZone,
      ambiguous: false,
    };
  }

  // "this month" / "past month"
  if (/\b(?:this|past|last)\s+month\b/.test(lower)) {
    const hours = 30 * 24;
    return {
      label: "last 30 days",
      since: new Date(now.getTime() - hours * 3_600_000),
      until: now,
      hours,
      timeZone,
      ambiguous: false,
    };
  }

  // "today" / "today's" / "this morning" / "latest" / "right now"
  if (/\btoday(?:'s)?\b|\bthis\s+(?:morning|afternoon|evening)\b|\bdaily\b|\btonight\b/.test(lower)) {
    const hours = 24;
    return {
      label: "last 24 hours",
      since: new Date(now.getTime() - hours * 3_600_000),
      until: now,
      hours,
      timeZone,
      ambiguous: false,
    };
  }

  // Ambiguous expressions that should trigger clarification when time is central
  if (/\b(some\s*time\s+ago|a\s+while\s+ago|back\s+then|earlier\s+this\s+year|recently)\b/.test(lower)) {
    return {
      label: "unspecified recent window",
      since: new Date(now.getTime() - 24 * 3_600_000),
      until: now,
      hours: 24,
      timeZone,
      ambiguous: true,
      clarification:
        "Which time window should I check — the last 24 hours, the last 3 days, or the last 7 days?",
    };
  }

  return null;
}
