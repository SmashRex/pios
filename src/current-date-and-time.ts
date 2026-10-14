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