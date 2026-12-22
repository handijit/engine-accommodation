/**
 * What each form of a record asks, in its order. Kept here, away from the screens, so that a test
 * holds every name against its record's definition: a form that names a field the record does not
 * have cannot be drawn.
 */
const FORM_FIELDS = Object.freeze({
  guestNew: ["kind", "name", "phone", "email", "tax_number", "nationality"],
  guestCard: [
    "kind",
    "name",
    "phone",
    "email",
    "nationality",
    "birth_date",
    "tax_number",
    "tax_office",
    "address",
    "district",
    "city",
    "opening_balance",
    "blacklisted",
    "deposit_required",
  ],
  guestPreferences: ["pillow", "allergy", "diet", "celebration"],
  roomType: [
    "code",
    "name",
    "base_adults",
    "max_adults",
    "max_children",
    "extra_beds",
    "active",
  ],
  /** A room of a type. */
  room: ["code", "room_type", "name", "floor", "features", "sellable"],
  /** A room sold by its name has the capacity itself. */
  roomByName: [
    "code",
    "name",
    "base_adults",
    "max_adults",
    "max_children",
    "floor",
    "features",
    "sellable",
  ],
  block: ["room", "starts_on", "ends_on", "block_kind", "reason"],
  employeeNew: ["name", "title", "phone", "hired_on"],
  employee: ["name", "title", "phone", "hired_on", "active", "left_on"],
  lostItem: ["description", "found_on", "room", "place", "found_by"],
  extra: ["name", "per", "sale_price", "vat_rate", "active"],
  contract: [
    "account",
    "name",
    "starts_on",
    "ends_on",
    "rate_mode",
    "commission_pct",
    "release_days",
  ],
  channel: ["name", "account", "commission_pct", "active"],
  bookingHead: [
    "contact_name",
    "phone",
    "email",
    "guest",
    "contract",
    "channel",
    "voucher_no",
    "segment",
    "group_name",
    "note",
  ],
  /** An option's end is changed with the rest of its head. */
  bookingOption: [
    "contact_name",
    "phone",
    "email",
    "guest",
    "contract",
    "channel",
    "option_until",
    "voucher_no",
    "segment",
    "group_name",
    "note",
  ],
} as const);

/** The record each form is of. */
const FORM_RECORDS: Readonly<Record<keyof typeof FORM_FIELDS, string>> =
  Object.freeze({
    guestNew: "guest",
    guestCard: "guest",
    guestPreferences: "guest",
    roomType: "room_type",
    room: "room",
    roomByName: "room",
    block: "room_block",
    employeeNew: "employee",
    employee: "employee",
    lostItem: "lost_item",
    extra: "extra_service",
    contract: "agency_contract",
    channel: "channel",
    bookingHead: "booking",
    bookingOption: "booking",
  });

export { FORM_FIELDS, FORM_RECORDS };
