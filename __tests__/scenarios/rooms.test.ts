import { describe, expect, it } from "vitest";

import { DAY, on, openHouse, smallHotel, tl } from "../support/house";

describe("the rooms (S02)", () => {
  it("are never given twice, nor on the nights they are not sold", () => {
    const {
      add,
      book,
      call,
      firstRoom,
      get,
      issue,
      list,
      rooms,
      standard,
      want,
    } = smallHotel();
    const [room, other] = rooms;
    const first = book([want(standard, 0, 3, { room: room.id })]);
    const second = book([want(standard, 2, 2)]);
    const refused = issue("bookings.assignRoom", {
      bookingRoom: firstRoom(second).id,
      room: room.id,
    });
    expect(refused).toMatchObject({
      code: "CONFLICT",
      message: "Bu oda o gecelerde başka bir rezervasyonda.",
      details: {
        reason: "roomTaken",
        conflicts: [{ id: firstRoom(first).id, kind: "booking" }],
      },
    });
    expect(firstRoom(second).room).toBeNull();
    const block = (from: number, to: number, one = room) => ({
      room: one.id,
      starts_on: on(from),
      ends_on: on(to),
      block_kind: "out_of_order",
      reason: "Klima",
    });
    expect(issue("rooms.block:save", block(1, 5)).code).toBe("CONFLICT");
    expect(list("rooms.block").total).toBe(0);
    // The day a guest leaves is the next one's.
    const closed = add("rooms.block", block(3, 5));
    expect(
      issue("bookings.changeRoom", {
        ...want(standard, 0, 4, { room: room.id }),
        bookingRoom: firstRoom(first).id,
        version: firstRoom(first).version,
      }).message
    ).toBe("Bu oda o gecelerde satış dışı.");
    call("bookings.assignRoom", {
      bookingRoom: firstRoom(second).id,
      room: other.id,
    });
    expect(get("bookings.booking", second.id)["is_room_missing"]).toBe(false);
    call("rooms.block:save", {
      id: closed.id,
      version: closed.version,
      ends_on: on(6),
    });
    expect(
      call<{ id: string }[]>("rooms.free", {
        roomType: standard.id,
        arrivalOn: on(2),
        departureOn: on(4),
      }).map(({ id }) => id)
    ).toEqual([rooms[2].id]);
    expect(list("rooms.block", { search: "101" }).total).toBe(1);
    expect(list("rooms.block", { search: "102" }).total).toBe(0);
  });

  it("answer a caller: what is free, for whom and for how much", () => {
    const { add, book, call, rooms, standard, suite, want } = smallHotel();
    book([want(standard, 0, 2)]);
    add("rooms.block", {
      room: rooms[0].id,
      starts_on: on(1),
      ends_on: on(2),
      block_kind: "maintenance",
      reason: "Boya",
    });
    const ask = (more: object) =>
      call<
        { id: string; free: number; issue: string | null; prices: object[] }[]
      >("rooms.availability", {
        arrivalOn: on(0),
        departureOn: on(3),
        adults: 2,
        ...more,
      });
    expect(ask({})).toMatchObject([
      {
        id: standard.id,
        free: 1,
        issue: null,
        prices: [{ board: "BB", total: tl(9_000) }],
      },
      { id: suite.id, free: 1, prices: [{ total: tl(18_000) }] },
    ]);
    expect(ask({ adults: 4 })[0]).toMatchObject({
      issue: expect.stringContaining("3 yetişkin"),
      prices: [],
    });
    // One night of a suite is not sold: no price, but its place is told.
    expect(ask({ departureOn: on(1) })[1]).toMatchObject({
      free: 1,
      prices: [],
    });
  });

  it("are given to those who wait, in one go", () => {
    const { book, call, get, issue, rooms, standard, today, want } =
      smallHotel();
    book([want(standard, 0, 2, { room: rooms[0].id })]);
    const waiting = [
      book([want(standard, 0, 1)]),
      book([want(standard, 0, 3)]),
      book([want(standard, 0, 2, { overbookReason: "Biri gelmez" })]),
    ];
    expect(
      today().items.filter(({ group }) => group === "unassigned")
    ).toHaveLength(2);
    const plan = call<
      { bookingRoom: string; room: string | null; roomTitle: string | null }[]
    >("bookings.autoAssign.preview", { day: DAY });
    expect(plan).toHaveLength(3);
    expect(plan.filter(({ room }) => room === null)).toHaveLength(1);
    expect(
      call("bookings.autoAssign", {
        rooms: plan.flatMap(({ bookingRoom, room }) =>
          room === null ? [] : [{ bookingRoom, room }]
        ),
      })
    ).toEqual({ assigned: 2 });
    expect(
      waiting
        .map(
          (booking) => get("bookings.booking", booking.id)["is_room_missing"]
        )
        .filter((isMissing) => isMissing === true)
    ).toHaveLength(1);
    expect(call("bookings.autoAssign.preview", { day: on(40) })).toEqual([]);
    expect(issue("bookings.autoAssign", { rooms: [] }).code).toBe("INVALID");
  });

  it("stand in the calendar with who has them and what is left", () => {
    const { add, book, call, checkIn, days, rooms, standard, suite, want } =
      smallHotel();
    const inside = book([want(standard, 0, 1)]);
    checkIn(inside, rooms[0]);
    book([want(suite, 2, 2)], { optionUntil: "2026-12-22T18:00" });
    add("rooms.block", {
      room: rooms[1].id,
      starts_on: on(1),
      ends_on: on(4),
      block_kind: "house_use",
      reason: "Personel",
    });
    const read = (roomType: string | null = null) =>
      call<{
        rooms: { title: string }[];
        items: { state: string; departureOn: string; room: string | null }[];
        free: { on: string; free: number }[];
      }>("rooms.calendar", { from: DAY, days: 7, roomType });
    const seen = read();
    expect(seen.rooms.map(({ title }) => title)).toEqual([
      "101",
      "102",
      "103",
      "201",
    ]);
    expect(seen.items.map(({ state }) => state)).toEqual([
      "in_house",
      "option",
      "house_use",
    ]);
    expect(seen.free.map(({ free }) => free)).toEqual([3, 3, 2, 2, 4, 4, 4]);
    expect(read(suite.id)).toMatchObject({
      rooms: [{ title: "201" }],
      items: [{ state: "option" }],
    });
    // A guest who did not leave has the room tonight too; the option's hour is over.
    days(2);
    const later = read();
    expect(later.items).toMatchObject([
      { state: "in_house", departureOn: on(3) },
      { state: "expired" },
      { state: "house_use" },
    ]);
    expect(later.free[2]).toEqual({ on: on(2), free: 1 });
  });

  it("keep their codes apart and go only when nothing names them", () => {
    const {
      add,
      book,
      change,
      get,
      issue,
      remove,
      room,
      rooms,
      standard,
      suite,
      type,
      want,
    } = smallHotel();
    expect(
      issue("rooms.room:save", { code: "101", room_type: standard.id })
        .fields[0]
    ).toMatchObject({ field: "code" });
    expect(
      issue("rooms.room-type:save", { code: "sta", name: "Başka" }).fields[0]
    ).toMatchObject({ field: "code" });
    expect(issue("rooms.room:save", { code: "999" }).fields[0]).toMatchObject({
      field: "room_type",
      message: "Oda tipini seçin.",
    });
    const booking = book([want(standard, 0, 1, { room: rooms[0].id })]);
    expect(remove("rooms.room", rooms[0])).toBe("CONFLICT");
    expect(remove("rooms.room-type", standard)).toBe("CONFLICT");
    expect(
      issue("rooms.room:save", {
        id: rooms[0].id,
        version: get("rooms.room", rooms[0].id).version,
        room_type: suite.id,
      }).message
    ).toContain("gelecek rezervasyon");
    change("rooms.room", rooms[0], { name: "Deniz", features: "Balkon" });
    expect(get("rooms.room", rooms[0].id)["title"]).toBe("101 · Deniz");
    const spare = room(suite, "301");
    change("rooms.room", spare, { room_type: standard.id });
    expect(remove("rooms.room", spare)).toBeUndefined();
    expect(remove("rooms.room-type", type("Aile"))).toBeUndefined();
    // A room off sale is not given to anyone, but keeps who it has.
    change("rooms.room", rooms[0], { sellable: false });
    expect(
      issue("bookings.create", {
        contactName: "Ali",
        channel: "phone",
        rooms: [want(standard, 5, 1, { room: rooms[0].id })],
      }).details["reason"]
    ).toBe("roomOff");
    change("bookings.booking", booking, { note: "Kalıyor" });
    expect(
      add("rooms.room-type", { code: "X", name: "Yeni" })["room_count"]
    ).toBe(0);
  });

  it("sold by their names have a type of their own behind them", () => {
    const { add, call, change, get, list, prices, read, remove } = openHouse();
    call("core.businessType.apply", { businessType: "guesthouse" });
    const room = add("rooms.room", {
      code: "1",
      name: "Lavanta",
      max_adults: 3,
    });
    const plain = add("rooms.room", { code: "2" });
    const kind = get("rooms.room", room.id)["room_type"] as string;
    expect(get("rooms.room-type", kind)).toMatchObject({
      name: "Lavanta",
      max_adults: 3,
      base_adults: 2,
    });
    change("rooms.room", room, {
      name: "Zeytin",
      base_adults: 4,
      max_adults: 4,
    });
    expect(get("rooms.room-type", kind)).toMatchObject({
      name: "Zeytin",
      base_adults: 4,
      max_adults: 4,
    });
    prices([{ roomTypeId: kind, price: tl(2_000) }]);
    const booking = add("bookings.booking", {
      contact_name: "Ece",
      arrival_on: DAY,
      departure_on: on(1),
      room_type: kind,
      adults: 4,
    });
    // The room is the type's only one.
    expect(get("bookings.booking", booking.id)).toMatchObject({
      room: room.id,
      is_room_missing: false,
    });
    expect(call("rooms.calendar", { from: DAY, days: 1 })).toMatchObject({
      free: [{ on: DAY, free: 1 }],
    });
    expect(remove("rooms.room", plain)).toBeUndefined();
    expect(list("rooms.room-type").total).toBe(1);
    expect(
      read("SELECT id FROM accommodation_room_type WHERE deleted_at IS NULL")
    ).toHaveLength(1);
  });
});
