import type { ReminderNotifyChannel, ReminderRecurrence, ReminderUrgency } from "../db/schema.js";

export type ParsedReminderRequest = {
  title: string | null;
  dueAt: Date | null;
  timeZone: string;
  recurrence: ReminderRecurrence;
  urgency: ReminderUrgency;
  notifyVia: ReminderNotifyChannel;
  ambiguous: boolean;
  clarificationQuestion: string | null;
  dateExpression: string | null;
};

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Sun .. 6 = Sat
};

const WEEKDAY_INDEX: Record<string, number> = {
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

const TIMEZONE_ALIASES: Array<[RegExp, string]> = [
  [/\b(?:wat|lagos)\b/i, "Africa/Lagos"],
  [/\b(?:utc|gmt)\b/i, "UTC"],
  [/\b(?:est|edt|new\s+york)\b/i, "America/New_York"],
  [/\b(?:pst|pdt|los\s+angeles)\b/i, "America/Los_Angeles"],
  [/\b(?:bst|london|uk\s+time)\b/i, "Europe/London"],
];

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const weekdayStr = (map.weekday ?? "sun").toLowerCase().slice(0, 3);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    weekday: WEEKDAY_INDEX[weekdayStr] ?? 0,
  };
}

/**
 * Converts a local wall clock date/time in an IANA timezone to a UTC Date,
 * correctly resolving DST offsets (spring-forward / fall-back).
 */
export function zonedWallTimeToUtc(
  wall: { year: number; month: number; day: number; hour: number; minute: number },
  timeZone: string
): Date {
  const targetWall = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
  let candidate = targetWall;

  for (let i = 0; i < 5; i += 1) {
    const observed = getZonedParts(new Date(candidate), timeZone);
    const observedWall = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute
    );
    const diff = targetWall - observedWall;
    if (diff === 0) return new Date(candidate);
    candidate += diff;
  }
  // If spring-forward gap skipped that exact minute, settle to next valid minute
  return new Date(candidate);
}

export function advanceRecurrenceInstant(
  currentDue: Date,
  recurrence: ReminderRecurrence,
  timeZone: string
): Date | null {
  if (recurrence === "none") return null;
  const parts = getZonedParts(currentDue, timeZone);

  if (recurrence === "daily") {
    const nextDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 1));
    return zonedWallTimeToUtc(
      {
        year: nextDate.getUTCFullYear(),
        month: nextDate.getUTCMonth() + 1,
        day: nextDate.getUTCDate(),
        hour: parts.hour,
        minute: parts.minute,
      },
      timeZone
    );
  }
  if (recurrence === "weekly") {
    const nextDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 7));
    return zonedWallTimeToUtc(
      {
        year: nextDate.getUTCFullYear(),
        month: nextDate.getUTCMonth() + 1,
        day: nextDate.getUTCDate(),
        hour: parts.hour,
        minute: parts.minute,
      },
      timeZone
    );
  }
  // monthly — clamp day-of-month safely (e.g., Jan 31 -> Feb 28/29)
  const targetMonthZero = parts.month; // current 1-based month becomes next month 0-based
  const targetYear = parts.year + Math.floor(targetMonthZero / 12);
  const nextMonthOneBased = (targetMonthZero % 12) + 1;
  const maxDaysInNextMonth = new Date(Date.UTC(targetYear, nextMonthOneBased, 0)).getUTCDate();
  const clampedDay = Math.min(parts.day, maxDaysInNextMonth);
  return zonedWallTimeToUtc(
    {
      year: targetYear,
      month: nextMonthOneBased,
      day: clampedDay,
      hour: parts.hour,
      minute: parts.minute,
    },
    timeZone
  );
}

function parseTimePart(text: string): {
  hour: number;
  minute: number;
  ambiguousMeridiem: boolean;
  matched: string;
} | null {
  // Explicit 12h with am/pm: "9am", "9:30 pm", "12:15am"
  const twelveHour = /\b(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/i.exec(text);
  if (twelveHour) {
    let hour = Number(twelveHour[1]);
    const minute = Number(twelveHour[2] ?? "0");
    const period = twelveHour[3]!.toLowerCase();
    if (period === "pm" && hour < 12) hour += 12;
    if (period === "am" && hour === 12) hour = 0;
    return { hour, minute, ambiguousMeridiem: false, matched: twelveHour[0] };
  }

  // Explicit 24h "at 14:30" or "08:00"
  const twentyFourHour = /\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/i.exec(text);
  if (twentyFourHour) {
    const hour = Number(twentyFourHour[1]);
    const minute = Number(twentyFourHour[2]);
    return { hour, minute, ambiguousMeridiem: false, matched: twentyFourHour[0] };
  }

  // Ambiguous bare "at 7" or "at 8" without am/pm
  const bareAtHour = /\bat\s+(1[0-2]|[1-9])\b(?!\s*(?:minutes?|mins?|hours?|hrs?|days?|am|pm|:))/i.exec(text);
  if (bareAtHour) {
    const h = Number(bareAtHour[1]);
    return { hour: h, minute: 0, ambiguousMeridiem: h >= 1 && h <= 12, matched: bareAtHour[0] };
  }

  // Named dayparts
  const partMatch = /\b(morning|afternoon|evening|tonight|noon|midnight)\b/i.exec(text);
  if (partMatch) {
    const part = partMatch[1]!.toLowerCase();
    const hour =
      part === "morning"
        ? 9
        : part === "noon"
          ? 12
          : part === "afternoon"
            ? 14
            : part === "evening"
              ? 18
              : part === "tonight"
                ? 20
                : 0;
    return { hour, minute: 0, ambiguousMeridiem: false, matched: partMatch[0] };
  }

  return null;
}

function cleanReminderTitle(raw: string): string {
  const cleaned = raw
    .replace(/^(?:please\s+)?(?:(?:set|create|add)\s+(?:a|an)\s+(?:urgent\s+)?(?:daily|weekly|monthly)?\s*reminder\s*(?:for|to|about)?|remind\s+me\s+(?:to|about)?)\s+/i, "")
    .replace(/\b(?:via|by|over)\s+(?:email|telegram|both(?:\s+email\s+and\s+telegram)?)\b/gi, "")
    .replace(/\b(?:as\s+urgent|urgently)\b/gi, "")
    .replace(/\b(?:every\s+(?:day|morning|evening|week|month)|daily|weekly|monthly)\b/gi, "")
    .replace(/\b(?:in\s+\d+\s+(?:minutes?|mins?|hours?|hrs?|days?|weeks?))\b/gi, "")
    .replace(/\b(?:on\s+)?(?:next\s+)?(?:today|tomorrow|tonight|monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thurs|friday|fri|saturday|sat|sunday|sun)\b/gi, "")
    .replace(/\b(?:on\s+)?\d{4}-\d{2}-\d{2}\b/gi, "")
    .replace(/\b(?:at\s+)?(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(?:am|pm)\b/gi, "")
    .replace(/\b(?:at\s+)?(?:[01]?\d|2[0-3]):[0-5]\d\b/gi, "")
    .replace(/\b(?:at\s+(?:1[0-2]|[1-9]))\b/gi, "")
    .replace(/\b(?:in\s+(?:wat|utc|gmt|est|edt|pst|pdt|bst|lagos|london|new\s+york))\b/gi, "")
    .replace(/\b(?:[A-Za-z_]+\/[A-Za-z_]+)\b/g, (token) => (isValidTimeZone(token) ? "" : token))
    .replace(/^[\s,:-]+|[\s,.:-]+$/g, "")
    .replace(/^\s*(?:to|for)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, 220);
}

export function parseReminderRequest(
  text: string,
  options: { now?: Date; defaultTimeZone?: string } = {}
): ParsedReminderRequest {
  const now = options.now ?? new Date();
  let timeZone = options.defaultTimeZone && isValidTimeZone(options.defaultTimeZone)
    ? options.defaultTimeZone
    : "Africa/Lagos";

  // Check explicit IANA timezone (e.g. "America/New_York", "Europe/London")
  for (const token of text.matchAll(/\b([A-Za-z_]+\/[A-Za-z_]+)\b/g)) {
    if (isValidTimeZone(token[1]!)) {
      timeZone = token[1]!;
      break;
    }
  }
  for (const [pattern, tz] of TIMEZONE_ALIASES) {
    if (pattern.test(text)) {
      timeZone = tz;
      break;
    }
  }

  let recurrence: ReminderRecurrence = "none";
  if (/\b(?:every\s+day|daily|every\s+morning|every\s+evening|every\s+night)\b/i.test(text)) {
    recurrence = "daily";
  } else if (/\b(?:every\s+week|weekly|every\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i.test(text)) {
    recurrence = "weekly";
  } else if (/\b(?:every\s+month|monthly)\b/i.test(text)) {
    recurrence = "monthly";
  }

  const urgency: ReminderUrgency = /\b(?:urgent|urgently|high\s+priority|critical)\b/i.test(text)
    ? "urgent"
    : "normal";

  let notifyVia: ReminderNotifyChannel = "telegram";
  if (/\b(?:email\s+and\s+telegram|telegram\s+and\s+email|both\s+channels?)\b/i.test(text)) {
    notifyVia = "both";
  } else if (/\b(?:via|by|over|send\s+(?:to|via))\s+email\b/i.test(text)) {
    notifyVia = urgency === "urgent" ? "both" : "email";
  } else if (urgency === "urgent") {
    notifyVia = "both";
  }

  const title = cleanReminderTitle(text) || null;

  // 1. Relative offset ("in 20 minutes", "in 2 hours", "in 3 days")
  const relMatch = /\bin\s+(\d{1,4})\s+(minutes?|mins?|hours?|hrs?|days?|weeks?)\b/i.exec(text);
  if (relMatch) {
    const qty = Number(relMatch[1]);
    const unit = relMatch[2]!.toLowerCase();
    const ms =
      unit.startsWith("min")
        ? qty * 60_000
        : unit.startsWith("h")
          ? qty * 3_600_000
          : unit.startsWith("d")
            ? qty * 86_400_000
            : qty * 7 * 86_400_000;
    const dueAt = new Date(now.getTime() + ms);
    return {
      title,
      dueAt,
      timeZone,
      recurrence,
      urgency,
      notifyVia,
      ambiguous: !title,
      clarificationQuestion: !title ? "What should I remind you about?" : null,
      dateExpression: relMatch[0],
    };
  }

  const nowParts = getZonedParts(now, timeZone);
  const timePart = parseTimePart(text);
  if (timePart?.ambiguousMeridiem) {
    return {
      title,
      dueAt: null,
      timeZone,
      recurrence,
      urgency,
      notifyVia,
      ambiguous: true,
      clarificationQuestion: `Did you mean ${String(timePart.hour).padStart(2, "0")}:00 AM or ${String(
        timePart.hour === 12 ? 12 : timePart.hour + 12
      ).padStart(2, "0")}:00 (${timeZone})?`,
      dateExpression: timePart.matched,
    };
  }

  // 2. Explicit ISO date YYYY-MM-DD
  const isoDateMatch = /\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/.exec(text);
  if (isoDateMatch) {
    const year = Number(isoDateMatch[1]);
    const month = Number(isoDateMatch[2]);
    const day = Number(isoDateMatch[3]);
    const hour = timePart?.hour ?? 9;
    const minute = timePart?.minute ?? 0;
    const dueAt = zonedWallTimeToUtc({ year, month, day, hour, minute }, timeZone);
    return {
      title,
      dueAt,
      timeZone,
      recurrence,
      urgency,
      notifyVia,
      ambiguous: !title,
      clarificationQuestion: !title ? "What should I remind you about?" : null,
      dateExpression: isoDateMatch[0],
    };
  }

  // 3. Today / Tomorrow
  if (/\b(today|tonight|tomorrow)\b/i.test(text)) {
    const isTomorrow = /\btomorrow\b/i.test(text);
    const baseDay = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + (isTomorrow ? 1 : 0)));
    const hour = timePart?.hour ?? 9;
    const minute = timePart?.minute ?? 0;
    const dueAt = zonedWallTimeToUtc(
      {
        year: baseDay.getUTCFullYear(),
        month: baseDay.getUTCMonth() + 1,
        day: baseDay.getUTCDate(),
        hour,
        minute,
      },
      timeZone
    );
    return {
      title,
      dueAt,
      timeZone,
      recurrence,
      urgency,
      notifyVia,
      ambiguous: !title,
      clarificationQuestion: !title ? "What should I remind you about?" : null,
      dateExpression: isTomorrow ? "tomorrow" : "today",
    };
  }

  // 4. Weekday ("Monday", "next Friday", "every Friday at 17:00")
  const weekdayMatch = /\b(?:(next|this|every)\s+)?(monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thur|thurs|friday|fri|saturday|sat|sunday|sun)\b/i.exec(
    text
  );
  if (weekdayMatch) {
    const targetDay = WEEKDAY_INDEX[weekdayMatch[2]!.toLowerCase()]!;
    let delta = (targetDay - nowParts.weekday + 7) % 7;
    if (delta === 0) {
      const candidateToday = zonedWallTimeToUtc(
        {
          year: nowParts.year,
          month: nowParts.month,
          day: nowParts.day,
          hour: timePart?.hour ?? 9,
          minute: timePart?.minute ?? 0,
        },
        timeZone
      );
      if (candidateToday.getTime() <= now.getTime() || weekdayMatch[1]?.toLowerCase() === "next") {
        delta = 7;
      }
    }
    const targetDate = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + delta));
    const dueAt = zonedWallTimeToUtc(
      {
        year: targetDate.getUTCFullYear(),
        month: targetDate.getUTCMonth() + 1,
        day: targetDate.getUTCDate(),
        hour: timePart?.hour ?? 9,
        minute: timePart?.minute ?? 0,
      },
      timeZone
    );
    return {
      title,
      dueAt,
      timeZone,
      recurrence,
      urgency,
      notifyVia,
      ambiguous: !title,
      clarificationQuestion: !title ? "What should I remind you about?" : null,
      dateExpression: weekdayMatch[0],
    };
  }

  // 5. Explicit time today or tomorrow (e.g. "every day at 08:00" or "at 6:30pm")
  if (timePart) {
    let candidate = zonedWallTimeToUtc(
      {
        year: nowParts.year,
        month: nowParts.month,
        day: nowParts.day,
        hour: timePart.hour,
        minute: timePart.minute,
      },
      timeZone
    );
    if (candidate.getTime() <= now.getTime()) {
      const tomorrow = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + 1));
      candidate = zonedWallTimeToUtc(
        {
          year: tomorrow.getUTCFullYear(),
          month: tomorrow.getUTCMonth() + 1,
          day: tomorrow.getUTCDate(),
          hour: timePart.hour,
          minute: timePart.minute,
        },
        timeZone
      );
    }
    return {
      title,
      dueAt: candidate,
      timeZone,
      recurrence,
      urgency,
      notifyVia,
      ambiguous: !title,
      clarificationQuestion: !title ? "What should I remind you about?" : null,
      dateExpression: timePart.matched,
    };
  }

  // 6. Missing schedule -> clarify safely instead of guessing!
  return {
    title,
    dueAt: null,
    timeZone,
    recurrence,
    urgency,
    notifyVia,
    ambiguous: true,
    clarificationQuestion: title
      ? `When should I remind you about "${title}"? (For example: "tomorrow at 9am", "in 2 hours", or "Monday at 10:00".)`
      : "What should I remind you about and when is it due?",
    dateExpression: null,
  };
}

export function formatReminderLocalTime(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      weekday: "short",
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(date);
  } catch {
    return date.toISOString();
  }
}
