const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Formats a calendar date ("2026-09-01") in the school's chosen format.
 * Calendar dates have no time or time zone, so this is plain text work: no
 * Date objects, and no risk of showing the day before in another time zone.
 */
export function formatCalendarDate(iso: string, format: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const [, yyyy, mm, dd] = match;
  switch (format) {
    case "MM/dd/yyyy":
      return `${mm}/${dd}/${yyyy}`;
    case "yyyy-MM-dd":
      return iso;
    case "d MMM yyyy":
      return `${Number(dd)} ${MONTHS[Number(mm) - 1]} ${yyyy}`;
    case "dd/MM/yyyy":
    default:
      return `${dd}/${mm}/${yyyy}`;
  }
}

/** Formats a moment in time as "<date in the school's format>, HH:mm" in the school's time zone. */
export function formatInstant(at: Date, timeZone: string, format: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return `${formatCalendarDate(`${parts.year}-${parts.month}-${parts.day}`, format)}, ${parts.hour}:${parts.minute}`;
}
