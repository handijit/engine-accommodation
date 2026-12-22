import { column, defineSchema } from "@handijitcom/engine-kit/sqlite";
import type { SchemaColumn, SchemaTable } from "@handijitcom/engine-kit/sqlite";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({
  name: "accommodation",
  prefix: "accommodation_",
});

const {
  text,
  required,
  optionalInstant,
  instant,
  day,
  optionalDay,
  optionalWallTime,
  list,
  key,
  flag,
  whole,
  scaled,
  ref,
  optionalRef,
  choice,
  currency,
} = column;

/** A choice that may be left empty (`''`). */
const choiceOrEmpty = (values: readonly string[]): SchemaColumn => ({
  sql: `TEXT NOT NULL DEFAULT '' CHECK ($ IN ('',${values.map((value) => `'${value}'`).join(",")}))`,
  spec: { type: "text" },
});

/** Section 3.1's tables in its order, by the module that writes them. */
const TABLES = {
  // party
  guest: {
    columns: {
      account_id: ref("party_account"),
      nationality: text,
      pillow: text,
      allergy: text,
      diet: text,
      celebration: text,
      blacklisted: flag(),
      deposit_required: flag(),
    },
    unique: [["account_id"]],
  },
  // rooms
  room_type: {
    columns: {
      code: required,
      code_key: key("code"),
      name: required,
      base_adults: whole("$ BETWEEN 1 AND 20", 2),
      max_adults: whole("$ BETWEEN 1 AND 20", 2),
      max_children: whole("$ BETWEEN 0 AND 10", 0),
      extra_beds: whole("$ BETWEEN 0 AND 5", 0),
      active: flag(true),
      // The type behind a room sold by its name: written with the room and never listed.
      hidden: flag(),
    },
    search: ["code", "name"],
    unique: [["code_key"]],
    checks: ["max_adults >= base_adults"],
  },
  room: {
    columns: {
      code: required,
      code_key: key("code"),
      name: text,
      room_type_id: ref("accommodation_room_type"),
      floor: text,
      features: text,
      sellable: flag(true),
    },
    search: ["code", "name"],
    unique: [["code_key"]],
    index: [["room_type_id"]],
  },
  room_block: {
    columns: {
      room_id: ref("accommodation_room"),
      starts_on: day,
      ends_on: day,
      kind: choice(["out_of_order", "maintenance", "house_use"]),
      reason: required,
    },
    search: ["reason"],
    index: [["room_id", "starts_on"], ["ends_on"]],
    checks: ["ends_on > starts_on"],
  },
  // bookings
  booking: {
    columns: {
      code: required,
      code_key: key("code"),
      status: choice([
        "option",
        "confirmed",
        "in_house",
        "checked_out",
        "cancelled",
        "no_show",
      ]),
      account_id: optionalRef("party_account"),
      contact_name: required,
      phone_e164: text,
      email: text,
      voucher_no: text,
      channel: choice([
        "walk_in",
        "phone",
        "message",
        "agency",
        "online",
        "other",
      ]),
      segment: text,
      group_name: text,
      option_until: optionalWallTime,
      booked_at: instant,
      note: text,
      cancel_reason: text,
      cancelled_on: optionalDay,
      // What its rooms add up to, written with every change of them.
      arrival_on: day,
      departure_on: day,
      room_count: whole("$ >= 0", 0),
      total: scaled("kurus"),
      currency,
    },
    search: ["code", "contact_name", "phone_e164", "voucher_no", "group_name"],
    unique: [["code_key"]],
    index: [
      ["status", "arrival_on"],
      ["account_id", "arrival_on"],
    ],
    raw: [
      // A search reads the index only: the condition's own column is in it for that.
      "CREATE INDEX $_recent_idx ON $ (arrival_on, search, status, deleted_at, id) WHERE deleted_at IS NULL",
    ],
    checks: [
      "status <> 'option' OR option_until IS NOT NULL",
      "status NOT IN ('cancelled','no_show') OR cancel_reason <> ''",
      "departure_on > arrival_on",
    ],
  },
  booking_room: {
    columns: {
      booking_id: ref("accommodation_booking"),
      room_type_id: ref("accommodation_room_type"),
      room_id: optionalRef("accommodation_room"),
      arrival_on: day,
      departure_on: day,
      adults: whole("$ >= 1", 1),
      child_ages_json: list,
      board_code: choice(["RO", "BB", "HB", "FB", "AI"]),
      // Each night's amount as it was agreed: a later price list never changes it.
      nights_json: list,
      total: scaled("kurus"),
      currency,
      price_manual: flag(),
      manual_reason: text,
      overbook_reason: text,
      status: choice([
        "active",
        "in_house",
        "checked_out",
        "cancelled",
        "no_show",
      ]),
    },
    index: [["booking_id"], ["arrival_on", "departure_on"], ["departure_on"]],
    raw: [
      // What is still to come or in the house: a few rows of all there ever were.
      `CREATE INDEX $_live_idx ON $ (arrival_on, departure_on, status, room_id, room_type_id, deleted_at)
        WHERE status IN ('active','in_house') AND deleted_at IS NULL`,
    ],
    checks: [
      "departure_on > arrival_on",
      "price_manual = 0 OR manual_reason <> ''",
    ],
  },
  // stays
  stay: {
    columns: {
      booking_room_id: ref("accommodation_booking_room"),
      room_id: ref("accommodation_room"),
      entered_on: day,
      left_on: optionalDay,
      checked_in_at: instant,
      checked_out_at: optionalInstant,
      moved_from_id: optionalRef("accommodation_stay"),
      move_reason: text,
    },
    index: [
      ["booking_room_id"],
      ["room_id", "left_on"],
      ["entered_on"],
      ["left_on", "booking_room_id"],
    ],
    raw: [
      "CREATE UNIQUE INDEX $_open_idx ON $ (booking_room_id) WHERE left_on IS NULL AND deleted_at IS NULL",
    ],
    checks: ["left_on IS NULL OR left_on >= entered_on"],
  },
  stay_guest: {
    columns: {
      stay_id: ref("accommodation_stay"),
      contact_id: optionalRef("party_contact"),
      first_name: required,
      last_name: required,
      nationality: required,
      id_kind: choice(["tckn", "passport", "id_card", "other"]),
      id_no: text,
      birth_on: optionalDay,
      gender: choiceOrEmpty(["f", "m"]),
      father_name: text,
      mother_name: text,
      is_primary: flag(),
      with_parent: flag(),
    },
    search: ["first_name", "last_name", "id_no"],
    index: [["stay_id"], ["contact_id"]],
    checks: ["with_parent = 1 OR id_no <> ''"],
  },
  guest_notice: {
    columns: {
      stay_guest_id: ref("accommodation_stay_guest"),
      kind: choice(["check_in", "check_out", "room_change"]),
      due_on: day,
      status: choice(["pending", "manual_done"]),
      done_on: optionalDay,
      reference: text,
    },
    unique: [["stay_guest_id", "kind"]],
    index: [["status", "due_on"]],
  },
} satisfies Readonly<Record<string, SchemaTable>>;

/**
 * The engine's tables (engine document section 3.1) as one migration step. Until the engine is
 * published this step may change; once a program has shipped, every change is a new step.
 */
const {
  sql: ACCOMMODATION_SCHEMA_V1_SQL,
  table: ACCOMMODATION_TABLE,
  tables: ACCOMMODATION_TABLES,
} = defineSchema(ENGINE.prefix, TABLES);

const SETTING_TABLE = ACCOMMODATION_TABLE.setting;

export {
  ACCOMMODATION_SCHEMA_V1_SQL,
  ACCOMMODATION_TABLE,
  ACCOMMODATION_TABLES,
  ENGINE,
  SETTING_TABLE,
};
