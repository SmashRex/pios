// The owner is in Nigeria. A server on Render runs in UTC, so the zone is set explicitly.
const OWNER_TIME_ZONE = "Africa/Lagos";

// Returns text like "Wednesday 14 October 2026 at 09:30 (Africa/Lagos)".
export function describeNow(now: Date = new Date()): string {
  const text = new Intl.DateTimeFormat("en-GB", {
    timeZone: OWNER_TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
  return `${text} (${OWNER_TIME_ZONE})`;
}

// Text like "Wednesday 14 October 2026" in the owner's time zone.
export function formatOwnerDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: OWNER_TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

// Text like "14 Oct, 04:00" in the owner's time zone.
export function formatOwnerDateTime(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: OWNER_TIME_ZONE,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}