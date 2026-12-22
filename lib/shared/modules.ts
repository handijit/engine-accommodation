/**
 * The engine's modules (engine document section 2) in their order. A program has a module or it
 * does not, fixed when it is built; nothing in the program switches one.
 */
const MODULE_LIST = [
  "core",
  "party",
  "attachments",
  "messaging",
  "rooms",
  "pricing",
  "agency",
  "billing",
  "bookings",
  "folio",
  "stays",
  "staff",
  "housekeeping",
  "nightaudit",
  "channels",
  "dashboard",
  "transfer",
  "sample",
  "shell",
] as const;

type AccommodationModule = (typeof MODULE_LIST)[number];

/** The module a module needs: a program that has the first must have the second. */
const MODULE_NEEDS: Readonly<Record<string, string>> = Object.freeze({
  party: "core",
  attachments: "core",
  messaging: "bookings",
  rooms: "core",
  pricing: "rooms",
  agency: "pricing",
  billing: "party",
  bookings: "pricing",
  folio: "bookings",
  stays: "folio",
  staff: "party",
  housekeeping: "staff",
  nightaudit: "stays",
  channels: "bookings",
  dashboard: "core",
  transfer: "core",
});

export type { AccommodationModule };
export { MODULE_LIST, MODULE_NEEDS };
