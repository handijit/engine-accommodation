/** The names other packages' rows call the engine's records by (`source_type`, `entity_type`). */
const ACCOMMODATION_RECORD_TYPES = Object.freeze({
  agencyContract: "accommodation.agency_contract",
  booking: "accommodation.booking",
  bookingRoom: "accommodation.booking_room",
  stay: "accommodation.stay",
  room: "accommodation.room",
  folio: "accommodation.folio",
  folioLine: "accommodation.folio_line",
  /** A debt written by hand on a card's account. */
  charge: "accommodation.charge",
} as const);

/** A state's colour on the screens (`ux/accommodation.md` section 2). */
type Tone = "info" | "warning" | "success" | "danger" | "neutral";

export type { Tone };
export { ACCOMMODATION_RECORD_TYPES };
