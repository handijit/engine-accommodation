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
  object,
  key,
  flag,
  whole,
  scaled,
  signed,
  optionalScaled,
  optionalId,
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
      // The fault it was closed for: it opens again when that is mended.
      source_type: text,
      source_id: optionalId,
    },
    search: ["reason"],
    index: [["room_id", "starts_on"], ["ends_on"]],
    checks: ["ends_on > starts_on"],
  },
  // agency
  agency_contract: {
    columns: {
      code: required,
      code_key: key("code"),
      account_id: ref("party_account"),
      name: required,
      starts_on: day,
      // The last night it is for.
      ends_on: day,
      rate_mode: choice(["net", "commission"]),
      commission_pct: scaled("pct2"),
      // Empty: the house's own rule.
      child_ages_json: list,
      early_booking_json: list,
      release_days: whole("$ BETWEEN 0 AND 120", 7),
      status: choice(["draft", "active", "ended"]),
    },
    search: ["code", "name"],
    unique: [["code_key"]],
    index: [["account_id"], ["status", "ends_on"]],
    checks: [
      "ends_on > starts_on",
      "(rate_mode = 'commission') = (commission_pct > 0)",
    ],
  },
  // How many rooms an agency has of a type on a night; a night without a row is sold freely.
  allotment: {
    columns: {
      contract_id: ref("accommodation_agency_contract"),
      room_type_id: ref("accommodation_room_type"),
      day,
      rooms: whole("$ >= 0"),
    },
    unique: [["contract_id", "room_type_id", "day"]],
    raw: [
      // What is kept on some nights, read out of the index alone at every sale.
      "CREATE INDEX $_day_idx ON $ (day, contract_id, room_type_id, rooms) WHERE rooms > 0 AND deleted_at IS NULL",
    ],
  },
  // channels
  channel: {
    columns: {
      name: required,
      name_key: key("name"),
      // Who pays the rooms sold on it; empty: the guest, at the house.
      account_id: optionalRef("party_account"),
      commission_pct: scaled("pct2"),
      // The house's type behind each room as the channel calls it, learned with its lists.
      room_type_map_json: object,
      active: flag(true),
    },
    search: ["name"],
    unique: [["name_key"]],
    index: [["account_id"]],
    checks: ["commission_pct = 0 OR account_id IS NOT NULL"],
  },
  channel_import: {
    columns: {
      channel_id: ref("accommodation_channel"),
      file_name: text,
      imported_at: instant,
      // How many bookings it opened, changed and gave up.
      result_json: object,
    },
    index: [["channel_id", "imported_at"]],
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
      contract_id: optionalRef("accommodation_agency_contract"),
      channel_id: optionalRef("accommodation_channel"),
      // What the channel's list said last: a list that says the same again changes nothing.
      channel_said_json: object,
      // Who pays the rooms when it is not the guest: the contract's agency, or the channel.
      payer_id: optionalRef("party_account"),
      // The payer's share as it was agreed with the booking: a later contract never changes it.
      commission_pct: scaled("pct2"),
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
      // Whether money or a charge is on it: its undo, and its removal, stop here.
      has_folio: flag(),
    },
    search: ["code", "contact_name", "phone_e164", "voucher_no", "group_name"],
    unique: [["code_key"]],
    index: [
      ["status", "arrival_on"],
      ["account_id", "arrival_on"],
    ],
    raw: [
      `CREATE INDEX $_contract_idx ON $ (contract_id, arrival_on)
        WHERE contract_id IS NOT NULL AND deleted_at IS NULL`,
      "CREATE INDEX $_channel_idx ON $ (channel_id) WHERE channel_id IS NOT NULL AND deleted_at IS NULL",
      "CREATE INDEX $_payer_idx ON $ (payer_id) WHERE payer_id IS NOT NULL AND deleted_at IS NULL",
      "CREATE INDEX $_voucher_idx ON $ (voucher_no) WHERE voucher_no <> '' AND deleted_at IS NULL",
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
      // The first night that is not on the account yet; null: none is. A room whose nights are
      // written has changed since, so no older step of the undo stack reaches it.
      posted_until: optionalDay,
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
      // The bookings of a room, which every search asks for by the room's number.
      "CREATE INDEX $_room_idx ON $ (room_id, booking_id) WHERE deleted_at IS NULL",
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
      // The first night it was given for: the one before, when a guest came after midnight for it.
      night_from: day,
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
    checks: [
      "left_on IS NULL OR left_on >= entered_on",
      "night_from <= entered_on",
    ],
  },
  stay_guest: {
    columns: {
      stay_id: ref("accommodation_stay"),
      // The stay's own day, never changed after: the register is read by it, newest first.
      entered_on: day,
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
    index: [["stay_id"], ["contact_id"], ["entered_on"]],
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
  // nightaudit
  business_day: {
    columns: {
      business_date: day,
      closed_at: instant,
      closed_by_id: optionalRef("employee_staff"),
      /** The notices still to be entered on the police's screen when it was closed. */
      pending_notices: whole(),
    },
    unique: [["business_date"]],
  },
  // housekeeping
  hk_status: {
    columns: {
      room_id: ref("accommodation_room"),
      status: choice(["clean", "dirty", "inspect", "out_of_order"]),
      changed_at: instant,
    },
    unique: [["room_id"]],
  },
  hk_task: {
    columns: {
      room_id: ref("accommodation_room"),
      business_date: day,
      kind: choice(["departure", "stayover", "fault", "inspect"]),
      staff_id: optionalRef("employee_staff"),
      status: choice(["open", "done", "cancelled"]),
      note: text,
      done_at: optionalInstant,
    },
    unique: [["room_id", "business_date", "kind"]],
    index: [
      ["business_date", "staff_id"],
      ["status", "business_date"],
    ],
    checks: ["(status = 'done') = (done_at IS NOT NULL)"],
  },
  lost_item: {
    columns: {
      code: required,
      code_key: key("code"),
      found_on: day,
      room_id: optionalRef("accommodation_room"),
      place: text,
      description: required,
      found_by: text,
      status: choice(["stored", "returned", "disposed"]),
      returned_to: text,
      closed_on: optionalDay,
    },
    search: ["code", "description", "place", "found_by", "returned_to"],
    unique: [["code_key"]],
    index: [["status", "found_on"]],
    checks: ["status = 'stored' OR closed_on IS NOT NULL"],
  },
  // folio
  folio: {
    columns: {
      code: required,
      code_key: key("code"),
      kind: choice(["guest", "company", "agency"]),
      booking_id: optionalRef("accommodation_booking"),
      // The booking's own account: what no route sends elsewhere is written on it.
      is_main: flag(),
      account_id: ref("party_account"),
      title: required,
      opened_on: day,
      // The day its debt counts from: that of the first thing written on it.
      charged_on: optionalDay,
      due_on: optionalDay,
      // What goes to another account of the booking, by its kind (`room`, `extra`).
      route_json: object,
      status: choice(["open", "closed"]),
      closed_on: optionalDay,
      // Its lines' sums, written with every line: what was charged, and what was paid of it.
      charged: scaled("kurus"),
      paid: signed("kurus"),
      currency,
    },
    search: ["code", "title"],
    unique: [["code_key"]],
    index: [["booking_id"], ["account_id"]],
    raw: [
      // A search reads the index only, as the bookings' does.
      "CREATE INDEX $_state_idx ON $ (status, opened_on, search, booking_id, deleted_at, id) WHERE deleted_at IS NULL",
      `CREATE UNIQUE INDEX $_main_idx ON $ (booking_id) WHERE is_main = 1 AND deleted_at IS NULL`,
    ],
    checks: ["(status = 'closed') = (closed_on IS NOT NULL)"],
  },
  folio_line: {
    class: "ledger",
    columns: {
      folio_id: ref("accommodation_folio"),
      business_date: day,
      kind: choice([
        "room",
        "extra",
        "lodging_tax",
        "discount",
        "fee",
        "payment",
        "refund",
        "transfer_in",
        "transfer_out",
        "correction",
      ]),
      // What it is about, which a line that moved or was corrected keeps.
      about: choice([
        "room",
        "extra",
        "lodging_tax",
        "fee",
        "room_discount",
        "extra_discount",
        "money",
      ]),
      description: required,
      product_id: optionalRef("product_product"),
      qty: scaled("qty4"),
      unit_price: optionalScaled("price4"),
      amount: signed("kurus"),
      vat_rate: scaled("pct2"),
      // A night's room, the line a tax or a discount is of, the money's movement.
      source_type: text,
      source_id: optionalId,
      night_on: optionalDay,
      // The line this one takes back: by its reversal, or by its move to another account.
      reverses_id: optionalRef("accommodation_folio_line"),
      reason: text,
    },
    index: [["folio_id", "business_date"], ["source_id"]],
    raw: [
      // Raporlar adds a period up from the index alone, two million lines or not.
      "CREATE INDEX $_day_idx ON $ (business_date, about, amount, kind, reverses_id, folio_id)",
      "CREATE UNIQUE INDEX $_reverses_idx ON $ (reverses_id) WHERE reverses_id IS NOT NULL",
      // A night is written once: taken back, its right amount is a correction.
      "CREATE UNIQUE INDEX $_night_idx ON $ (source_id, night_on) WHERE kind = 'room' AND reverses_id IS NULL",
    ],
    checks: ["reverses_id IS NULL OR kind <> 'transfer_in'"],
  },
} satisfies Readonly<Record<string, SchemaTable>>;

/** The engine's first tables, as they were published: this step never changes. */
const { sql: ACCOMMODATION_SCHEMA_V1_SQL } = defineSchema(
  ENGINE.prefix,
  TABLES
);

/**
 * The days a room was off sale, `[{ from, to }]`, `to` null while it is: on the others it was one of
 * the house's rooms. A room version 1 had off sale did not say since when: it takes the day its
 * record was last changed.
 */
const off_sale_json = list;
const ACCOMMODATION_SCHEMA_V2_SQL = `ALTER TABLE ${ENGINE.prefix}room ADD COLUMN off_sale_json ${off_sale_json.sql.replaceAll("$", "off_sale_json")};
UPDATE ${ENGINE.prefix}room SET off_sale_json = json_array(json_object('from', date(updated_at, '+3 hours'), 'to', NULL))
  WHERE sellable = 0;`;

/**
 * The discount of a whole booking, one of the two: a rate stays a rate as its nights and extras come,
 * an amount stays the amount.
 */
const discount_rate = optionalScaled("pct2");
const discount_amount = optionalScaled("kurus");
const ACCOMMODATION_SCHEMA_V4_SQL = Object.entries({
  discount_rate,
  discount_amount,
})
  .map(
    ([name, { sql }]) =>
      `ALTER TABLE ${ENGINE.prefix}booking ADD COLUMN ${name} ${sql.replaceAll("$", name)};`
  )
  .join("\n");

/** The tables (engine document section 3.1) as every step has left them. */
const { table: ACCOMMODATION_TABLE, tables: ACCOMMODATION_TABLES } =
  defineSchema(ENGINE.prefix, {
    ...TABLES,
    room: {
      ...TABLES.room,
      columns: { ...TABLES.room.columns, off_sale_json },
    },
    booking: {
      ...TABLES.booking,
      columns: { ...TABLES.booking.columns, discount_rate, discount_amount },
    },
  });

const SETTING_TABLE = ACCOMMODATION_TABLE.setting;

export {
  ACCOMMODATION_SCHEMA_V1_SQL,
  ACCOMMODATION_SCHEMA_V2_SQL,
  ACCOMMODATION_SCHEMA_V4_SQL,
  ACCOMMODATION_TABLE,
  ACCOMMODATION_TABLES,
  ENGINE,
  SETTING_TABLE,
};
