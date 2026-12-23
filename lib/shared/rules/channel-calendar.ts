import { addDays } from "@handijitcom/date";
import { foldTurkish } from "@handijitcom/tr";

/** A calendar file as a list's sheet: what `suggestColumns` and the import read. */
type CalendarSheet = {
  readonly headers: readonly string[];
  readonly rows: readonly (readonly (string | null)[])[];
};

/** Who a calendar's reservation is for: the sites leave the guest's name out of it. */
const UNNAMED_GUEST = "İsimsiz misafir";
/** Nights a calendar only calls full: a reservation, or days the house closed on the site. */
const CLOSED_NIGHTS = "Kapalı geceler";

const HEADERS = [
  "Rezervasyon no",
  "Misafir",
  "Giriş",
  "Çıkış",
  "Oda tipi",
  "Durum",
  "Not",
] as const;
const MAX_REFERENCE = 40;
const TURKEY_MS = 3 * 3_600_000;

/** The day of `20261224`, `20261224T140000` or, told in UTC, `20261224T220000Z` in Turkey. */
const dayOf = (value: string | undefined): string | null => {
  const found = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(
    value ?? ""
  );
  if (found === null) return null;
  const [year, month, day, hour, minute, second] = found
    .slice(1, 7)
    .map((part) => Number(part ?? 0)) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const time = Date.UTC(year, month - 1, day, hour, minute, second);
  return new Date(found[7] === undefined ? time : time + TURKEY_MS)
    .toISOString()
    .slice(0, 10);
};
const plain = (value: string | undefined): string =>
  (value ?? "")
    .replace(/\\n/gi, "\n")
    .replace(/\\([\\;,])/g, "$1")
    .trim();

const CLOSED =
  /not available|unavailable|closed|blocked|kapali|dolu|musait degil/;
const RESERVED = /^(?:reserved|booked|rezerve|rezervasyon|reservation)?$/;
const guestOf = (summary: string): string => {
  const said = foldTurkish(summary);
  if (CLOSED.test(said)) return CLOSED_NIGHTS;
  return RESERVED.test(said) ? UNNAMED_GUEST : summary;
};

/** The site's own number, where the event links to its reservation; else the event's. */
const referenceOf = (uid: string, description: string): string =>
  /\/reservations\/details\/(\w+)/.exec(description)?.[1] ??
  uid.replace(/@.*$/, "").slice(-MAX_REFERENCE);

/**
 * A site's calendar file (ICS) as a list: an event is a reservation of the calendar's one room. The
 * room is called what the calendar is, or its file. Null: it is no calendar.
 */
const calendarSheet = (
  text: string,
  fileName: string
): CalendarSheet | null => {
  // A long line goes on in the next one, after a blank.
  const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  if (!lines.some((line) => line.trim() === "BEGIN:VCALENDAR")) return null;
  const events: Map<string, string>[] = [];
  let event: Map<string, string> | null = null;
  let room = fileName.replace(/\.\w+$/, "").replace(/ ?\(\d+\)$/, "");
  for (const line of lines) {
    const mark = line.trim();
    if (mark === "BEGIN:VEVENT") events.push((event = new Map()));
    else if (mark === "END:VEVENT") event = null;
    else {
      const [, name, value] = /^([\w-]+)(?:;[^:]*)?:(.*)$/.exec(line) ?? [];
      if (name === undefined || value === undefined) continue;
      if (event !== null) event.set(name.toUpperCase(), value.trim());
      else if (name.toUpperCase() === "X-WR-CALNAME" && value.trim() !== "")
        room = plain(value);
    }
  }
  return {
    headers: HEADERS,
    rows: events.map((one) => {
      const from = dayOf(one.get("DTSTART"));
      const description = plain(one.get("DESCRIPTION"));
      return [
        referenceOf(plain(one.get("UID")), description),
        guestOf(plain(one.get("SUMMARY"))),
        from,
        // An event without an end is of its one day.
        dayOf(one.get("DTEND")) ?? (from === null ? null : addDays(from, 1)),
        // A comma would read as several rooms.
        room.replaceAll(",", " "),
        one.get("STATUS") ?? null,
        description === "" ? null : description,
      ];
    }),
  };
};

export { calendarSheet, CLOSED_NIGHTS, UNNAMED_GUEST };
