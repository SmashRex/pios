type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

function partsInTimeZone(date: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
  };
}

function wallTimeToInstant(parts: ZonedParts, timeZone: string): Date {
  const targetWallTime = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute
  );
  let candidate = targetWallTime;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const observed = partsInTimeZone(new Date(candidate), timeZone);
    const observedWallTime = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute
    );
    const difference = targetWallTime - observedWallTime;
    if (difference === 0) return new Date(candidate);
    candidate += difference;
  }

  throw new Error(`Local time does not exist in ${timeZone}`);
}

export function nextDailyInstant(
  localTime: string,
  timeZone: string,
  now: Date = new Date()
): Date {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(localTime);
  if (!match) throw new Error(`Invalid daily schedule time: ${localTime}`);

  const current = partsInTimeZone(now, timeZone);
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  let date = new Date(Date.UTC(current.year, current.month - 1, current.day));

  for (let offset = 0; offset < 3; offset += 1) {
    const candidate = wallTimeToInstant(
      {
        year: date.getUTCFullYear(),
        month: date.getUTCMonth() + 1,
        day: date.getUTCDate(),
        hour,
        minute,
      },
      timeZone
    );
    if (candidate.getTime() > now.getTime()) return candidate;
    date = new Date(date.getTime() + 86_400_000);
  }

  throw new Error(`Could not calculate next daily run for ${timeZone}`);
}

export function nextWeeklyInstant(
  dayOfWeek: number, // 0 = Sunday .. 6 = Saturday
  localTime: string,
  timeZone: string,
  now: Date = new Date()
): Date {
  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
    throw new Error(`Invalid weekly dayOfWeek: ${dayOfWeek}`);
  }
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(localTime);
  if (!match) throw new Error(`Invalid weekly schedule time: ${localTime}`);

  const current = partsInTimeZone(now, timeZone);
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  let date = new Date(Date.UTC(current.year, current.month - 1, current.day));

  for (let offset = 0; offset < 10; offset += 1) {
    const weekday = date.getUTCDay();
    if (weekday === dayOfWeek) {
      const candidate = wallTimeToInstant(
        {
          year: date.getUTCFullYear(),
          month: date.getUTCMonth() + 1,
          day: date.getUTCDate(),
          hour,
          minute,
        },
        timeZone
      );
      if (candidate.getTime() > now.getTime()) return candidate;
    }
    date = new Date(date.getTime() + 86_400_000);
  }

  throw new Error(`Could not calculate next weekly run for ${timeZone}`);
}

