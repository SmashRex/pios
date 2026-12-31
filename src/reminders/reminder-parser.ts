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

const MONTH_INDEX: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

const MONTH_PATTERN =
  "(?:january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)";

const TIMEZONE_ALIASES: Array<[RegExp, string]> = [
  [/\b(?:wat|in\s+lagos|lagos\s+time)\b/i, "Africa/Lagos"],
  [/\b(?:utc|gmt)\b/i, "UTC"],
  [/\b(?:est|edt|in\s+new\s+york|new\s+york\s+time)\b/i, "America/New_York"],
  [/\b(?:pst|pdt|in\s+los\s+angeles|los\s+angeles\s+time)\b/i, "America/Los_Angeles"],
  [/\b(?:bst|in\s+london|london\s+time|uk\s+time)\b/i, "Europe/London"],
];

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() + 1 === month &&
    dt.getUTCDate() === day
  );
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

/**
 * Advances a recurring reminder forward until its next occurrence is strictly
 * after `afterNow`, capping iterations to avoid unbounded loops on stale dates.
 */
export function advanceRecurrenceToFuture(
  currentDue: Date,
  recurrence: ReminderRecurrence,
  timeZone: string,
  afterNow: Date = new Date()
): Date | null {
  let next = advanceRecurrenceInstant(currentDue, recurrence, timeZone);
  let guard = 0;
  while (next && next.getTime() <= afterNow.getTime() && guard < 400) {
    next = advanceRecurrenceInstant(next, recurrence, timeZone);
    guard += 1;
  }
  return next;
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

  // Explicit 12h with daypart words: "8 in the morning", "7:30 in the evening", "9 at night"
  const spokenDaypart =
    /\b(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s+(?:in\s+the\s+|at\s+)?(morning|afternoon|evening|night)\b/i.exec(
      text
    );
  if (spokenDaypart) {
    let hour = Number(spokenDaypart[1]);
    const minute = Number(spokenDaypart[2] ?? "0");
    const period = spokenDaypart[3]!.toLowerCase();
    if (period === "morning") {
      if (hour === 12) hour = 0;
    } else if (hour < 12) {
      hour += 12;
    }
    return { hour, minute, ambiguousMeridiem: false, matched: spokenDaypart[0] };
  }

  // Ambiguous bare "at 7" or "at 8" without am/pm
  const bareAtHour = /\bat\s+(1[0-2]|[1-9])\b(?!\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?|am|pm|:))/i.exec(text);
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

function parseMonthDayPart(text: string): {
  month: number;
  day: number;
  year: number | null;
  matched: string;
} | null {
  const monthFirst = new RegExp(
    `\\b(?:on\\s+)?(${MONTH_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d{2}))?\\b`,
    "i"
  ).exec(text);
  if (monthFirst) {
    const month = MONTH_INDEX[monthFirst[1]!.toLowerCase()];
    const day = Number(monthFirst[2]);
    const year = monthFirst[3] ? Number(monthFirst[3]) : null;
    if (month) return { month, day, year, matched: monthFirst[0] };
  }

  const dayFirst = new RegExp(
    `\\b(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_PATTERN})(?:,?\\s+(20\\d{2}))?\\b`,
    "i"
  ).exec(text);
  if (dayFirst) {
    const day = Number(dayFirst[1]);
    const month = MONTH_INDEX[dayFirst[2]!.toLowerCase()];
    const year = dayFirst[3] ? Number(dayFirst[3]) : null;
    if (month) return { month, day, year, matched: dayFirst[0] };
  }

  return null;
}

function resolveTimeZoneFromText(text: string, defaultTimeZone?: string): {
  timeZone: string;
  explicitOverride: boolean;
} {
  let timeZone = defaultTimeZone && isValidTimeZone(defaultTimeZone)
    ? defaultTimeZone
    : "Africa/Lagos";
  let explicitOverride = false;

  for (const token of text.matchAll(/\b([A-Za-z_]+\/[A-Za-z_]+)\b/g)) {
    if (isValidTimeZone(token[1]!)) {
      timeZone = token[1]!;
      explicitOverride = true;
      break;
    }
  }
  if (!explicitOverride) {
    for (const [pattern, tz] of TIMEZONE_ALIASES) {
      if (pattern.test(text)) {
        timeZone = tz;
        explicitOverride = true;
        break;
      }
    }
  }
  return { timeZone, explicitOverride };
}

function stripScheduleAndMetadataTokens(raw: string): string {
  const monthFirstRe = new RegExp(
    `\\b(?:on\\s+)?${MONTH_PATTERN}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+20\\d{2})?\\b`,
    "gi"
  );
  const dayFirstRe = new RegExp(
    `\\b(?:on\\s+)?\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_PATTERN}(?:,?\\s+20\\d{2})?\\b`,
    "gi"
  );
  return raw
    .replace(/\b(?:via|by|over)\s+(?:email|telegram|both(?:\s+email\s+and\s+telegram)?)\b/gi, "")
    .replace(/\b(?:email\s+and\s+telegram|telegram\s+and\s+email|both\s+channels?)\b/gi, "")
    .replace(/\b(?:as\s+urgent|urgently)\b/gi, "")
    .replace(/\b(?:every\s+(?:day|morning|evening|night|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|daily|weekly|monthly)\b/gi, "")
    .replace(/\b(?:in\s+\d+\s+(?:minutes?|mins?|hours?|hrs?|days?|weeks?))\b/gi, "")
    .replace(/\b(?:on\s+)?next\s+week\b/gi, "")
    .replace(/\b(?:on\s+)?(?:next\s+|this\s+)?(?:today|tomorrow|tonight|monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thur|thurs|friday|fri|saturday|sat|sunday|sun)\b/gi, "")
    .replace(/\b(?:on\s+)?\d{4}-\d{2}-\d{2}\b/gi, "")
    .replace(monthFirstRe, "")
    .replace(dayFirstRe, "")
    .replace(/\b(?:at\s+)?(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s+(?:in\s+the\s+|at\s+)?(?:morning|afternoon|evening|night)\b/gi, "")
    .replace(/\b(?:at\s+)?(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(?:am|pm)\b/gi, "")
    .replace(/\b(?:at\s+)?(?:[01]?\d|2[0-3]):[0-5]\d\b/gi, "")
    .replace(/\b(?:at\s+(?:1[0-2]|[1-9]))\b/gi, "")
    .replace(/\b(?:noon|midnight)\b/gi, "")
    .replace(/\b(?:in\s+(?:lagos|london|new\s+york|los\s+angeles)(?:\s+time)?|(?:lagos|london|new\s+york|los\s+angeles|uk)\s+time)\b/gi, "")
    .replace(/\b(?:in\s+)?(?:wat|utc|gmt|est|edt|pst|pdt|bst)\b/gi, "")
    .replace(/\b(?:[A-Za-z_]+\/[A-Za-z_]+)\b/g, (token) => (isValidTimeZone(token) ? "" : token))
    .replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, "")
    .replace(/^\s*(?:to|for|at|on|in)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

const REMINDER_LEAD_RE =
  /^(?:please\s+)?(?:(?:set|create|add)\s+(?:a|an)\s+(?:urgent\s+)?(?:daily|weekly|monthly)?\s*reminder(?:\s+(?:for|to|about))?|remind\s+me(?:\s+(?:to|about))?)\s+/i;

function cleanReminderTitle(raw: string): string {
  const withoutLead = raw.replace(REMINDER_LEAD_RE, "");
  return stripScheduleAndMetadataTokens(withoutLead)
    .replace(/^[\s,.:;-]+/, "")
    .replace(REMINDER_LEAD_RE, "")
    .replace(/^\s*(?:to|for|about)\s+/i, "")
    .slice(0, 220);
}

export function parseReminderRequest(
  text: string,
  options: { now?: Date; defaultTimeZone?: string } = {}
): ParsedReminderRequest {
  const now = options.now ?? new Date();
  const { timeZone } = resolveTimeZoneFromText(text, options.defaultTimeZone);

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
    if (qty <= 0) {
      return {
        title,
        dueAt: null,
        timeZone,
        recurrence,
        urgency,
        notifyVia,
        ambiguous: true,
        clarificationQuestion: "Please specify a positive future time offset (for example: \"in 15 minutes\" or \"in 2 hours\").",
        dateExpression: relMatch[0],
      };
    }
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
    if (!isValidCalendarDate(year, month, day)) {
      return {
        title,
        dueAt: null,
        timeZone,
        recurrence,
        urgency,
        notifyVia,
        ambiguous: true,
        clarificationQuestion: `${isoDateMatch[0]} is not a valid calendar date. Please provide a valid future date.`,
        dateExpression: isoDateMatch[0],
      };
    }
    const hour = timePart?.hour ?? 9;
    const minute = timePart?.minute ?? 0;
    const dueAt = zonedWallTimeToUtc({ year, month, day, hour, minute }, timeZone);
    if (dueAt.getTime() <= now.getTime()) {
      return {
        title,
        dueAt: null,
        timeZone,
        recurrence,
        urgency,
        notifyVia,
        ambiguous: true,
        clarificationQuestion: `That date and time (${isoDateMatch[0]}) is already in the past. Please choose a future date and time.`,
        dateExpression: isoDateMatch[0],
      };
    }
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

  // 3. Natural month-day date ("Jan 15", "January 15, 2027", "15 Jan 2027")
  const monthDay = parseMonthDayPart(text);
  if (monthDay) {
    let year = monthDay.year ?? nowParts.year;
    if (!isValidCalendarDate(year, monthDay.month, monthDay.day)) {
      if (monthDay.year === null && monthDay.month === 2 && monthDay.day === 29) {
        // Look up next leap year if no year was explicitly specified
        let candidateYear = nowParts.year;
        while (!isValidCalendarDate(candidateYear, 2, 29) && candidateYear < nowParts.year + 8) {
          candidateYear += 1;
        }
        year = candidateYear;
      } else {
        return {
          title,
          dueAt: null,
          timeZone,
          recurrence,
          urgency,
          notifyVia,
          ambiguous: true,
          clarificationQuestion: `"${monthDay.matched.trim()}" is not a valid calendar date. Please provide a valid future date.`,
          dateExpression: monthDay.matched,
        };
      }
    }
    const hour = timePart?.hour ?? 9;
    const minute = timePart?.minute ?? 0;
    let dueAt = zonedWallTimeToUtc({ year, month: monthDay.month, day: monthDay.day, hour, minute }, timeZone);
    if (monthDay.year === null && dueAt.getTime() <= now.getTime()) {
      const nextYear = year + 1;
      if (isValidCalendarDate(nextYear, monthDay.month, monthDay.day)) {
        dueAt = zonedWallTimeToUtc({ year: nextYear, month: monthDay.month, day: monthDay.day, hour, minute }, timeZone);
      }
    }
    if (dueAt.getTime() <= now.getTime()) {
      return {
        title,
        dueAt: null,
        timeZone,
        recurrence,
        urgency,
        notifyVia,
        ambiguous: true,
        clarificationQuestion: `That date and time (${monthDay.matched.trim()}) is already in the past. Please choose a future date and time.`,
        dateExpression: monthDay.matched,
      };
    }
    return {
      title,
      dueAt,
      timeZone,
      recurrence,
      urgency,
      notifyVia,
      ambiguous: !title,
      clarificationQuestion: !title ? "What should I remind you about?" : null,
      dateExpression: monthDay.matched,
    };
  }

  // 4. Today / Tonight / Tomorrow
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
    if (!isTomorrow && dueAt.getTime() <= now.getTime()) {
      return {
        title,
        dueAt: null,
        timeZone,
        recurrence,
        urgency,
        notifyVia,
        ambiguous: true,
        clarificationQuestion: "That time earlier today has already passed. Did you mean tomorrow at that time or another future date?",
        dateExpression: "today",
      };
    }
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

  // 5. Weekday ("Monday", "next Friday", "every Friday at 17:00")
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

  // 6. "next week"
  if (/\bnext\s+week\b/i.test(text)) {
    const nextWeekDate = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + 7));
    const dueAt = zonedWallTimeToUtc(
      {
        year: nextWeekDate.getUTCFullYear(),
        month: nextWeekDate.getUTCMonth() + 1,
        day: nextWeekDate.getUTCDate(),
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
      dateExpression: "next week",
    };
  }

  // 7. Explicit time today or tomorrow (e.g. "every day at 08:00" or "at 6:30pm")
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

  // 8. Missing schedule -> clarify safely instead of guessing!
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

export type ParsedReminderUpdate = {
  title?: string;
  dueAt?: Date;
  timeZone?: string;
  recurrence?: ReminderRecurrence;
  urgency?: ReminderUrgency;
  notifyVia?: ReminderNotifyChannel;
  status?: "pending" | "paused";
  ambiguous: boolean;
  clarificationQuestion: string | null;
  hasAnyChange: boolean;
};

export function parseReminderUpdate(
  text: string,
  existing: {
    title: string;
    dueAt: Date;
    timeZone: string;
    recurrence: ReminderRecurrence;
    urgency: ReminderUrgency;
    notifyVia: ReminderNotifyChannel;
    status: string;
  },
  options: { now?: Date } = {}
): ParsedReminderUpdate {
  const now = options.now ?? new Date();
  const { timeZone: resolvedTz, explicitOverride: tzChanged } = resolveTimeZoneFromText(
    text,
    existing.timeZone
  );

  // Detect pause / resume state changes
  let nextStatus: "pending" | "paused" | undefined;
  if (/\b(?:pause|snooze|hold|suspend)\b/i.test(text)) {
    nextStatus = "paused";
  } else if (/\b(?:resume|unpause|reactivate|re-enable)\b/i.test(text)) {
    nextStatus = "pending";
  }

  // Detect explicit title / content updates
  let nextTitle: string | undefined;
  const renameMatch =
    /\b(?:rename|retitle)\s+(?:the\s+|my\s+)?(?:reminder(?:\s*(?:number|no\.?|#)?\s*\d{1,2})?|.+?\s+reminder|it|that)\s+(?:to|as)\s+(.+)$/i.exec(text) ??
    /\b(?:change|update|edit)\s+(?:the\s+|my\s+)?(?:reminder(?:\s*(?:number|no\.?|#)?\s*\d{1,2})?|.+?\s+reminder|it|that)(?:'s)?\s+(?:title|text|content|name|message)\s+to\s+(.+)$/i.exec(text) ??
    /\b(?:change|update|edit)\s+(?:the\s+|my\s+)?(?:reminder(?:\s*(?:number|no\.?|#)?\s*\d{1,2})?|.+?\s+reminder)\s+to\s+say\s+(.+)$/i.exec(text);

  if (renameMatch?.[1]) {
    const candidate = stripScheduleAndMetadataTokens(renameMatch[1]).replace(/^["']|["']$/g, "").trim();
    if (candidate.length >= 2) {
      nextTitle = candidate.slice(0, 220);
    }
  } else if (
    !/\b(?:move|reschedule|postpone|shift|push|pause|resume)\b/i.test(text) &&
    !/\b(?:time|date|schedule|channel|urgency)\s+to\b/i.test(text)
  ) {
    const genericUpdateTo =
      /\b(?:update|change|edit)\s+(?:the\s+|my\s+)?(?:reminder\s*(?:number|no\.?|#)?\s*\d{1,2}|[0-9a-f-]{36}|.+?\s+reminder)\s+to\s+(.+)$/i.exec(text);
    if (genericUpdateTo?.[1]) {
      const stripped = stripScheduleAndMetadataTokens(genericUpdateTo[1]).replace(/^["']|["']$/g, "").trim();
      if (stripped.length >= 2 && !/^(?:say|be|urgent|normal|daily|weekly|monthly|one-?time)$/i.test(stripped)) {
        nextTitle = stripped.slice(0, 220);
      }
    }
  }

  // Recurrence / urgency / channel updates
  let nextRecurrence: ReminderRecurrence | undefined;
  if (/\b(?:stop\s+repeating|one-?time|no\s+recurrence|non-recurring)\b/i.test(text)) {
    nextRecurrence = "none";
  } else if (/\b(?:every\s+day|daily|every\s+morning|every\s+evening|every\s+night)\b/i.test(text)) {
    nextRecurrence = "daily";
  } else if (/\b(?:every\s+week|weekly|every\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i.test(text)) {
    nextRecurrence = "weekly";
  } else if (/\b(?:every\s+month|monthly)\b/i.test(text)) {
    nextRecurrence = "monthly";
  }

  let nextUrgency: ReminderUrgency | undefined;
  if (/\b(?:urgent|urgently|high\s+priority|critical)\b/i.test(text)) {
    nextUrgency = "urgent";
  } else if (/\b(?:normal\s+priority|non-?urgent)\b/i.test(text)) {
    nextUrgency = "normal";
  }

  let nextNotifyVia: ReminderNotifyChannel | undefined;
  if (/\b(?:email\s+and\s+telegram|telegram\s+and\s+email|both\s+channels?)\b/i.test(text)) {
    nextNotifyVia = "both";
  } else if (/\b(?:via|by|over|to)\s+email\b/i.test(text)) {
    nextNotifyVia = "email";
  } else if (/\b(?:via|by|over|to)\s+telegram\b/i.test(text)) {
    nextNotifyVia = "telegram";
  }

  // Schedule / Date / Time parsing
  const existingParts = getZonedParts(existing.dueAt, resolvedTz);
  const relMatch = /\bin\s+(\d{1,4})\s+(minutes?|mins?|hours?|hrs?|days?|weeks?)\b/i.exec(text);
  const isoDateMatch = /\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/.exec(text);
  const monthDay = parseMonthDayPart(text);
  const hasTodayTomorrow = /\b(today|tonight|tomorrow)\b/i.test(text);
  const weekdayMatch = /\b(?:(next|this|every)\s+)?(monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thur|thurs|friday|fri|saturday|sat|sunday|sun)\b/i.exec(
    text
  );
  const hasNextWeek = /\bnext\s+week\b/i.test(text);
  const timePart = parseTimePart(text);
  const hasScheduleTokens = Boolean(
    relMatch || isoDateMatch || monthDay || hasTodayTomorrow || weekdayMatch || hasNextWeek || timePart
  );

  let nextDueAt: Date | undefined;
  if (timePart?.ambiguousMeridiem) {
    return {
      title: nextTitle,
      timeZone: tzChanged ? resolvedTz : undefined,
      recurrence: nextRecurrence,
      urgency: nextUrgency,
      notifyVia: nextNotifyVia,
      status: nextStatus,
      ambiguous: true,
      clarificationQuestion: `Did you mean ${String(timePart.hour).padStart(2, "0")}:00 AM or ${String(
        timePart.hour === 12 ? 12 : timePart.hour + 12
      ).padStart(2, "0")}:00 (${resolvedTz})?`,
      hasAnyChange: false,
    };
  }

  if (hasScheduleTokens) {
    const hasExplicitDatePart = Boolean(relMatch || isoDateMatch || monthDay || hasTodayTomorrow || weekdayMatch || hasNextWeek);
    if (hasExplicitDatePart) {
      // Preserve existing wall-clock hour/minute when only the date changed
      const parsed = parseReminderRequest(text, { now, defaultTimeZone: resolvedTz });
      if (parsed.ambiguous && !parsed.dueAt && parsed.clarificationQuestion && /past|not a valid|positive/i.test(parsed.clarificationQuestion)) {
        return {
          title: nextTitle,
          timeZone: tzChanged ? resolvedTz : undefined,
          recurrence: nextRecurrence,
          urgency: nextUrgency,
          notifyVia: nextNotifyVia,
          status: nextStatus,
          ambiguous: true,
          clarificationQuestion: parsed.clarificationQuestion,
          hasAnyChange: false,
        };
      }
      if (parsed.dueAt) {
        if (!timePart && !relMatch) {
          const dateParts = getZonedParts(parsed.dueAt, resolvedTz);
          nextDueAt = zonedWallTimeToUtc(
            {
              year: dateParts.year,
              month: dateParts.month,
              day: dateParts.day,
              hour: existingParts.hour,
              minute: existingParts.minute,
            },
            resolvedTz
          );
          if (nextDueAt.getTime() <= now.getTime()) {
            return {
              title: nextTitle,
              timeZone: tzChanged ? resolvedTz : undefined,
              ambiguous: true,
              clarificationQuestion: "That updated date and time would be in the past. Please specify a future date and time.",
              hasAnyChange: false,
            };
          }
        } else {
          nextDueAt = parsed.dueAt;
        }
      }
    } else if (timePart) {
      // Time-only update: keep the reminder's existing calendar date if in the future;
      // if existing dueAt was already in the past, resolve next future occurrence today/tomorrow.
      if (existing.dueAt.getTime() > now.getTime()) {
        const candidate = zonedWallTimeToUtc(
          {
            year: existingParts.year,
            month: existingParts.month,
            day: existingParts.day,
            hour: timePart.hour,
            minute: timePart.minute,
          },
          resolvedTz
        );
        if (candidate.getTime() <= now.getTime()) {
          return {
            title: nextTitle,
            timeZone: tzChanged ? resolvedTz : undefined,
            ambiguous: true,
            clarificationQuestion: "That new time on the reminder's current date has already passed. Did you mean tomorrow at that time or another future date?",
            hasAnyChange: false,
          };
        }
        nextDueAt = candidate;
      } else {
        const parsed = parseReminderRequest(text, { now, defaultTimeZone: resolvedTz });
        nextDueAt = parsed.dueAt ?? undefined;
      }
    }
  } else if (tzChanged) {
    // Only timezone changed — preserve wall-clock or keep existing instant if valid
    nextDueAt = existing.dueAt;
  }

  const hasAnyChange = Boolean(
    nextTitle !== undefined ||
      nextDueAt !== undefined ||
      tzChanged ||
      nextRecurrence !== undefined ||
      nextUrgency !== undefined ||
      nextNotifyVia !== undefined ||
      nextStatus !== undefined
  );

  return {
    title: nextTitle,
    dueAt: nextDueAt,
    timeZone: tzChanged ? resolvedTz : undefined,
    recurrence: nextRecurrence,
    urgency: nextUrgency,
    notifyVia: nextNotifyVia,
    status: nextStatus,
    ambiguous: !hasAnyChange,
    clarificationQuestion: !hasAnyChange
      ? `When should I move "${existing.title}" to, or what would you like to change? (For example: a new title, "tomorrow at 9am", or "pause".)`
      : null,
    hasAnyChange,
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
