import {
  ALL_RECORDS,
  BLOCK,
  BOOKING,
  FORM_FIELDS,
  FORM_RECORDS,
  ROOM_TYPE,
} from "@handijitcom/engine-accommodation";
import { describe, expect, it } from "vitest";

/** The names a form asks that its record cannot be given. */
const strangers = (record: string, fields: readonly string[]): string[] => {
  const definition = ALL_RECORDS.find(({ id }) => id === record);
  return fields.filter((name) => {
    const field = definition?.fields[name];
    return field === undefined || field.readOnly === true;
  });
};

describe("a form", () => {
  it("asks only what its record has", () => {
    for (const [form, fields] of Object.entries(FORM_FIELDS))
      expect([
        form,
        strangers(FORM_RECORDS[form as keyof typeof FORM_FIELDS], fields),
      ]).toEqual([form, []]);
  });

  it("asks everything a record cannot be saved without", () => {
    const NEW: Readonly<Record<string, readonly string[]>> = {
      guest: FORM_FIELDS.guestNew,
      room_type: FORM_FIELDS.roomType,
      room: FORM_FIELDS.room,
      room_block: FORM_FIELDS.block,
      extra_service: FORM_FIELDS.extra,
    };
    for (const { id, fields } of ALL_RECORDS) {
      const asked = NEW[id];
      if (asked === undefined) continue;
      expect([
        id,
        Object.entries(fields)
          .filter(
            ([name, field]) =>
              field.required === true &&
              field.default === undefined &&
              !asked.includes(name)
          )
          .map(([name]) => name),
      ]).toEqual([id, []]);
    }
  });

  it("is told of days the wrong way round and of a reason too short", () => {
    const fieldsOf = (
      { rules }: { rules?: unknown },
      row: object
    ): readonly string[] =>
      (rules as (row: object) => readonly { field: string }[])(row).map(
        ({ field }) => field
      );
    expect(
      fieldsOf(BOOKING, {
        arrival_on: "2026-12-24",
        departure_on: "2026-12-24",
      })
    ).toEqual(["departure_on"]);
    expect(fieldsOf(BOOKING, { arrival_on: "2026-12-24" })).toEqual([]);
    expect(fieldsOf(BOOKING, {})).toEqual([]);
    expect(
      fieldsOf(BLOCK, {
        starts_on: "2026-12-24",
        ends_on: "2026-12-23",
        reason: "x",
      })
    ).toEqual(["ends_on", "reason"]);
    expect(fieldsOf(BLOCK, { starts_on: "2026-12-24" })).toEqual([]);
    expect(fieldsOf(BLOCK, {})).toEqual([]);
    expect(fieldsOf(ROOM_TYPE, { base_adults: 3, max_adults: 2 })).toEqual([
      "max_adults",
    ]);
    expect(fieldsOf(ROOM_TYPE, { base_adults: 3 })).toEqual([]);
    expect(fieldsOf(ROOM_TYPE, {})).toEqual([]);
  });

  it("asks somewhere everything a record can be given", () => {
    const asked = new Map<string, string[]>();
    for (const [form, fields] of Object.entries(FORM_FIELDS)) {
      const record = FORM_RECORDS[form as keyof typeof FORM_FIELDS];
      asked.set(record, [...(asked.get(record) ?? []), ...fields]);
    }
    // Asked by a page of its own: a new booking's steps, and the price table.
    const elsewhere: Readonly<Record<string, readonly string[]>> = {
      booking: [
        "arrival_on",
        "departure_on",
        "room_type",
        "room",
        "adults",
        "board",
        "price",
      ],
      // The day it is issued.
      invoice: ["date"],
    };
    const left = ALL_RECORDS.filter(({ id }) => id !== "season_price")
      .map(({ id, fields }) => [
        id,
        Object.entries(fields)
          .filter(
            ([name, field]) =>
              field.readOnly !== true &&
              ![...(asked.get(id) ?? []), ...(elsewhere[id] ?? [])].includes(
                name
              )
          )
          .map(([name]) => name),
      ])
      .filter(([, names]) => (names as string[]).length > 0);
    expect(Object.fromEntries(left)).toEqual({});
  });
});
