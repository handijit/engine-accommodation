// Sales channels: their lists taken, what clashes, what is full, and who pays (engine document
// sections 5.2 `channels` and 12 S09).
import {
  calendarSheet,
  readChannelList,
  suggestColumns,
} from "@handijitcom/engine-accommodation";
import { expect, it } from "vitest";

import { on, openHouse, smallHotel, tl } from "../support/house";
import type { Row, Values } from "../support/house";

type Hotel = ReturnType<typeof smallHotel>;
type Listed = {
  reference: string;
  kind: string;
  why: string | null;
  canPick: boolean;
  booking: string | null;
  rooms: string;
  total: number | null;
  before: { arrivalOn: string; total: number } | null;
};
type Cell = string | number | null;

const KEYS = [
  "reference",
  "name",
  "arrival",
  "departure",
  "roomType",
  "rooms",
  "price",
  "status",
  "phone",
] as const;
const MAPPING = Object.fromEntries(KEYS.map((key, index) => [key, index]));

const channelHouse = (house: Hotel = smallHotel(), values: Values = {}) => {
  const channel = house.add("channels.channel", {
    name: "Örnek Site",
    ...values,
  });
  /** A line of the list, the nights from today. */
  const line = (
    reference: string,
    from: number,
    nights: number,
    more: Partial<Record<(typeof KEYS)[number], Cell>> = {}
  ): Cell[] => {
    const cells: Partial<Record<(typeof KEYS)[number], Cell>> = {
      reference,
      name: `Misafir ${reference}`,
      arrival: on(from),
      departure: on(from + nights),
      roomType: "Standart",
      price: `${String(nights * 2_500)},00 TL`,
      status: "ok",
      ...more,
    };
    return KEYS.map((key) => cells[key] ?? null);
  };
  const input = (rows: readonly Cell[][], more: Values = {}): Values => ({
    channel: channel.id,
    fileName: "liste.xlsx",
    rows,
    mapping: MAPPING,
    ...more,
  });
  const preview = (rows: readonly Cell[][], more: Values = {}) =>
    house.call<{
      roomNames: { name: string; roomType: string | null }[];
      rows: Listed[];
    }>("channels.import.preview", input(rows, more));
  const kinds = (rows: readonly Cell[][]): Record<string, string> =>
    Object.fromEntries(
      preview(rows).rows.map(({ kind, reference }) => [reference, kind])
    );
  const commit = (
    rows: readonly Cell[][],
    picked: readonly string[],
    more: Values = {}
  ) =>
    house.call<{ opened: number; changed: number; cancelled: number }>(
      "channels.import.commit",
      input(rows, { picked, ...more })
    );
  const byReference = (reference: string): Row =>
    house.list("bookings.booking", { search: reference }).rows[0] as Row;
  return {
    ...house,
    byReference,
    channel,
    commit,
    input,
    kinds,
    line,
    preview,
  };
};

const known = (rows: readonly { reference: string }[], reference: string) =>
  rows.find((row) => row.reference === reference);

it("takes a list once, and lists what clashes apart (S09)", () => {
  const house = channelHouse();
  // The suite is taken on the nights the channel sold it for.
  house.book([house.want(house.suite, 3, 2)]);
  const rows = [
    house.line("A1", 1, 2),
    house.line("A2", 3, 2, { roomType: "Suit", price: 12_000 }),
    house.line("A3", 5, 1, { phone: "0555 000 10 20" }),
  ];
  const { rows: listed } = house.preview(rows);
  expect(listed.map(({ kind, reference }) => [reference, kind])).toEqual([
    ["A2", "conflict"],
    ["A1", "new"],
    ["A3", "new"],
  ]);
  expect(listed[0]).toMatchObject({
    canPick: true,
    why: "Suit: bu tarihlerde boş oda yok.",
  });
  // Looking wrote nothing.
  expect(house.list("bookings.booking").total).toBe(1);
  expect(house.commit(rows, ["A1", "A3"])).toEqual({
    opened: 2,
    changed: 0,
    cancelled: 0,
  });
  expect(house.byReference("A3")).toMatchObject({
    contact_name: "Misafir A3",
    phone: "+905550001020",
    channel: "online",
    channel_name: "Örnek Site",
    voucher_no: "A3",
    total: tl(2_500),
  });
  expect(house.byReference("A2")).toBeUndefined();
  expect(
    house.get("channels.channel", house.channel.id)["imported_at"]
  ).toBeTruthy();
  // The same file again: only the clash is left, and it is not written by itself.
  expect(house.kinds(rows)).toEqual({ A1: "same", A2: "conflict", A3: "same" });
  expect(
    house.issue("channels.import.commit", house.input(rows, { picked: ["A1"] }))
  ).toMatchObject({ code: "CONFLICT" });
  // Taken over a full type only with its reason.
  expect(
    house.issue("channels.import.commit", house.input(rows, { picked: ["A2"] }))
  ).toMatchObject({
    code: "BLOCKED",
    fields: [{ field: "overbookReason" }],
  });
  house.commit(rows, ["A2"], { overbookReason: "Kanal iptal etmiyor" });
  expect(house.byReference("A2")["is_overbooked"]).toBe(true);
  expect(house.kinds(rows)).toEqual({ A1: "same", A2: "same", A3: "same" });
});

it("takes the whole list back in one step", () => {
  const house = channelHouse();
  house.commit([house.line("A1", 1, 2), house.line("A2", 4, 2)], ["A1", "A2"]);
  house.engine().undo.undo();
  expect(house.list("bookings.booking").total).toBe(0);
  expect(
    house.get("channels.channel", house.channel.id)["imported_at"]
  ).toBeNull();
});

it("gives the last room to the first who asks, after what was given up", () => {
  const house = channelHouse();
  house.commit([house.line("A1", 1, 2, { roomType: "Suit" })], ["A1"]);
  const rows = [
    house.line("A2", 1, 2, { roomType: "Suit" }),
    house.line("A3", 2, 2, { roomType: "Suit" }),
    house.line("A1", 1, 2, { roomType: "Suit", status: "cancelled_by_guest" }),
  ];
  expect(house.kinds(rows)).toEqual({
    A1: "cancelled",
    A2: "new",
    A3: "conflict",
  });
  expect(house.commit(rows, ["A1", "A2"])).toEqual({
    opened: 1,
    changed: 0,
    cancelled: 1,
  });
  expect(house.byReference("A1")).toMatchObject({
    state: "cancelled",
    cancel_reason: "Kanalda iptal edildi",
  });
  // Given up and said so again: nothing to do.
  expect(house.kinds(rows)["A1"]).toBe("same");
});

it("changes only what the channel changed, and keeps the room the house gave", () => {
  const house = channelHouse();
  const first = house.line("A1", 2, 2, { rooms: 2, price: "10000" });
  house.commit([first], ["A1"]);
  const booking = house.byReference("A1");
  const { rooms } = house.detail(booking);
  expect(rooms.map(({ total }) => total)).toEqual([tl(5_000), tl(5_000)]);
  house.call("bookings.assignRoom", {
    bookingRoom: rooms[0]?.id,
    room: house.rooms[0].id,
  });
  // A better room of the house's own: the list that says the same leaves it.
  house.call("bookings.changeRoom", {
    ...house.want(house.suite, 2, 2),
    bookingRoom: rooms[1]?.id,
    version: house.get("bookings.room", rooms[1]?.id ?? "").version,
    room: null,
    childAges: [],
  });
  expect(house.kinds([first])).toEqual({ A1: "same" });
  const longer = house.line("A1", 2, 3, { rooms: 2, price: "15.000,00 TRY" });
  const [row] = house.preview([longer]).rows;
  expect(row).toMatchObject({
    kind: "changed",
    total: tl(15_000),
    before: { arrivalOn: on(2) },
  });
  expect(house.commit([longer], ["A1"]).changed).toBe(1);
  const after = house.detail(booking).rooms;
  expect(after.map((room) => [room["room_title"], room["type_name"]])).toEqual([
    ["101", "Standart"],
    [null, "Suit"],
  ]);
  expect(house.get("bookings.booking", booking.id)).toMatchObject({
    departure_on: on(5),
    total: tl(15_000),
  });
  // One room fewer, then one more; the room it had is taken on the new nights.
  house.commit([house.line("A1", 2, 3, { price: 7_500 })], ["A1"]);
  expect(house.get("bookings.booking", booking.id)["room_count"]).toBe(1);
  const blocked = house.book([
    house.want(house.standard, 8, 2, { room: house.rooms[0].id }),
  ]);
  expect(blocked.id).toBeTruthy();
  house.commit([house.line("A1", 7, 2, { rooms: 2, price: 10_000 })], ["A1"]);
  expect(
    house
      .detail(booking)
      .rooms.filter(({ state }) => state === "active")
      .map((room) => [room["arrival_on"], room["room_title"]])
  ).toEqual([
    [on(7), null],
    [on(7), null],
  ]);
  // Sold as another type.
  house.commit(
    [house.line("A1", 7, 2, { roomType: "Suit", price: 10_000 })],
    ["A1"]
  );
  expect(house.firstRoom(booking)["type_name"]).toBe("Suit");
});

it("leaves to the user what a list may not decide", () => {
  const house = channelHouse();
  const rows = [
    house.line("A1", 0, 2),
    house.line("A2", 1, 2),
    house.line("A3", 1, 2),
  ];
  house.commit(rows, ["A1", "A2", "A3"]);
  house.checkIn(house.byReference("A1"), house.rooms[0]);
  house.call("billing.collect", {
    booking: house.byReference("A2").id,
    amount: tl(500),
    method: "cash",
  });
  house.call("bookings.cancel", {
    booking: house.byReference("A3").id,
    reason: "Aradı, gelmiyor",
  });
  const { rows: listed } = house.preview([
    house.line("A1", 0, 3),
    house.line("A2", 1, 2, { status: "İptal edildi" }),
    house.line("A3", 1, 3),
  ]);
  expect(known(listed, "A1")).toMatchObject({ kind: "issue", canPick: false });
  expect(known(listed, "A2")).toMatchObject({
    kind: "cancelled",
    why: "Alınmış ödeme var; iadesini hesabından yapın.",
  });
  expect(known(listed, "A3")).toMatchObject({ kind: "issue" });
  expect(
    house.kinds([house.line("A1", 0, 2, { status: "cancelled" })])
  ).toEqual({ A1: "issue" });
  expect(
    house.kinds([house.line("A3", 1, 2, { status: "cancelled" })])
  ).toEqual({ A3: "same" });
  // What the user changed by hand as the channel says it is no news either.
  const { id, version } = house.firstRoom(house.byReference("A1"));
  house.call("bookings.changeRoom", {
    ...house.want(house.standard, 0, 3),
    bookingRoom: id,
    version,
    room: house.rooms[0].id,
    childAges: [],
    manual: { total: tl(7_500), reason: "Uzattı" },
  });
  expect(house.kinds([house.line("A1", 0, 3)])).toEqual({ A1: "same" });
  house.checkOut([house.firstRoom(house.byReference("A1")).stay as string]);
  expect(house.preview([house.line("A1", 0, 4)]).rows[0]?.why).toContain(
    "çıkmış"
  );
});

it("knows a booking typed by hand by the channel's number", () => {
  const house = channelHouse();
  house.book([house.want(house.standard, 2, 2)], {
    channel: "online",
    voucherNo: "B7",
  });
  expect(house.kinds([house.line("B7", 2, 2, { price: 6_600 })])).toEqual({
    B7: "same",
  });
  const later = house.line("B7", 3, 2, { price: null });
  expect(house.kinds([later])).toEqual({ B7: "changed" });
  house.commit([later], ["B7"]);
  expect(house.byReference("B7")).toMatchObject({
    arrival_on: on(3),
    total: tl(7_200),
  });
  expect(house.list("bookings.booking").total).toBe(1);
});

it("learns the channel's room names, and asks for those it does not know", () => {
  const house = channelHouse();
  const rows = [
    house.line("A1", 1, 1, { roomType: "Deluxe Double" }),
    house.line("A2", 1, 1, { roomType: "suit" }),
    house.line("A3", 1, 1, { roomType: null }),
  ];
  const { roomNames, rows: listed } = house.preview(rows);
  expect(roomNames).toEqual([
    { name: "Deluxe Double", roomType: null },
    { name: "suit", roomType: house.suite.id },
    { name: "", roomType: null },
  ]);
  expect(known(listed, "A1")).toMatchObject({
    kind: "issue",
    why: "“Deluxe Double” için oda tipini seçin.",
    rooms: "Deluxe Double",
  });
  expect(known(listed, "A3")).toMatchObject({
    why: "Listede oda tipi yok; karşılığını seçin.",
  });
  house.commit(rows, ["A1"], {
    types: { "Deluxe Double": house.standard.id },
  });
  expect(
    house.preview([house.line("A4", 1, 1, { roomType: "Deluxe Double" })])
      .roomNames[0]?.roomType
  ).toBe(house.standard.id);
});

it("refuses a list it cannot read, and a price that is not in the list's own", () => {
  const house = channelHouse();
  const refused = (more: Values): unknown =>
    house.issue(
      "channels.import.preview",
      house.input([house.line("A1", 1, 1)], more)
    ).fields[0]?.field;
  expect([
    refused({ rows: [[null, "Toplam"]] }),
    refused({ rows: [] }),
    refused({ mapping: { ...MAPPING, arrival: undefined } }),
  ]).toEqual(["mapping.reference", "rows", "mapping.arrival"]);
  expect(
    house.issue(
      "channels.import.preview",
      house.input([house.line("A1", 1, 1)], { channel: "none" })
    ).code
  ).toBe("NOT_FOUND");
  // The house's own list has the price, but the suite is not sold for one night.
  const [row] = house.preview([
    house.line("A1", 1, 1, { roomType: "Suit", price: null }),
  ]).rows;
  expect(row).toMatchObject({ kind: "issue", canPick: false, total: null });
});

it("skips what is over, and what was given up before it came", () => {
  const house = channelHouse();
  expect(
    house.kinds([
      house.line("A1", -5, 2),
      house.line("A2", 2, 2, { status: "canceled" }),
      house.line("A3", 2, 2, { status: "no_show" }),
    ])
  ).toEqual({ A1: "past", A2: "past", A3: "issue" });
});

it("writes the rooms on the channel's account when it is the channel that pays", () => {
  const base = smallHotel();
  base.setting("folio.lodgingTax", []);
  const agency = base.add("party.account", {
    name: "Örnek Site A.Ş.",
    kind: "company",
    phone: null,
  });
  expect(
    base.issue("channels.channel:save", {
      name: "Örnek",
      commission_pct: 1_500,
    }).fields[0]?.field
  ).toBe("account");
  const house = channelHouse(base, {
    account: agency.id,
    commission_pct: 1_500,
  });
  house.commit([house.line("A1", 0, 1, { price: 2_000 })], ["A1"]);
  const booking = house.byReference("A1");
  expect(house.call("bookings.detail", { booking: booking.id })).toMatchObject({
    isAgencyPaid: true,
  });
  house.checkIn(booking, house.rooms[0]);
  house.days(1);
  house.call("folio.postNights", {});
  // Its share off, and no commission left for the guest to see.
  expect(
    house
      .call<Row[]>("folio.ofBooking", { booking: booking.id })
      .map(({ charged, guest }) => [guest === agency.id, charged])
  ).toEqual([
    [false, 0],
    [true, tl(1_700)],
  ]);
  // Its card is the channel's: neither goes while the other is there.
  expect(house.remove("party.account", agency)).toBe("CONFLICT");
  house.change("channels.channel", house.channel, {
    account: null,
    commission_pct: null,
  });
  // What was sold stays the way it was agreed.
  expect(house.call("bookings.detail", { booking: booking.id })).toMatchObject({
    isAgencyPaid: true,
  });
  expect(house.remove("party.account", agency)).toBe("CONFLICT");
  expect(house.remove("channels.channel", house.channel)).toBe("CONFLICT");
  expect(
    house
      .report("income", { period: { from: on(0), to: on(2) }, by: "channel" })
      .rows.map(({ name }) => name)
  ).toEqual(["Örnek Site"]);
});

it("keeps a channel's name its own, and goes with its lists when it sold nothing", () => {
  const house = channelHouse();
  expect(
    house.issue("channels.channel:save", { name: "ÖRNEK SİTE" }).fields[0]
      ?.field
  ).toBe("name");
  const rows = [house.line("A1", 1, 1)];
  house.commit(rows, ["A1"]);
  const booking = house.byReference("A1");
  const contractless = house.issue("bookings.booking:save", {
    id: booking.id,
    version: booking.version,
    contract: "none",
  });
  expect(contractless.code).toBeTruthy();
  house.remove("bookings.booking", booking);
  expect(house.remove("channels.channel", house.channel)).toBeUndefined();
});

it("sells a house's rooms by name from the list, and never one twice", () => {
  const house = openHouse();
  house.call("core.businessType.apply", { businessType: "guesthouse" });
  const room = house.add("rooms.room", {
    code: "Taş Oda",
    name: "Taş Oda",
    base_adults: 2,
    max_adults: 2,
  });
  const site = house.add("channels.channel", { name: "Örnek Site" });
  const taken = [
    ["A1", "Ada Kaya", on(1), on(3), "Taş Oda", 4_000],
    ["A2", "Can Kaya", on(2), on(4), "Taş Oda", 4_000],
  ];
  const input = {
    channel: site.id,
    rows: taken,
    mapping: {
      reference: 0,
      name: 1,
      arrival: 2,
      departure: 3,
      roomType: 4,
      price: 5,
    },
  };
  const { rows } = house.call<{ rows: Listed[] }>(
    "channels.import.preview",
    input
  );
  expect(rows.map(({ canPick, kind }) => [kind, canPick])).toEqual([
    ["conflict", false],
    ["new", true],
  ]);
  house.call("channels.import.commit", { ...input, picked: ["A1"] });
  expect(house.list("bookings.room").rows[0]).toMatchObject({ room: room.id });
});

it("says what to close at the channels, and writes it as a calendar", () => {
  const house = channelHouse();
  house.book([house.want(house.suite, 1, 2)]);
  house.book([house.want(house.suite, 5, 2)]);
  const closed = (from = 0, to = 10) =>
    house.call<{ name: string; closed: unknown[] }[]>("channels.closeList", {
      from: on(from),
      to: on(to),
    });
  expect(closed()).toMatchObject([
    { name: "Standart", closed: [] },
    {
      name: "Suit",
      closed: [
        { from: on(1), to: on(2) },
        { from: on(5), to: on(6) },
      ],
    },
  ]);
  const refused = (from: number, to: number): unknown =>
    house.issue("channels.closeList", { from: on(from), to: on(to) }).fields[0]
      ?.field;
  expect([refused(2, 1), refused(0, 92)]).toEqual(["to", "to"]);
  const { fileName, text } = house.call<{ fileName: string; text: string }>(
    "channels.ics.export",
    { roomType: house.suite.id }
  );
  expect(fileName).toBe(`Suit dolu günler ${on(0)}.ics`);
  expect(text.split("\r\n").filter((line) => line.startsWith("DT"))).toEqual([
    "DTSTAMP:20261222T090000Z",
    "DTSTART;VALUE=DATE:20261223",
    "DTEND;VALUE=DATE:20261225",
    "DTSTAMP:20261222T090000Z",
    "DTSTART;VALUE=DATE:20261227",
    "DTEND;VALUE=DATE:20261229",
  ]);
  expect(text).toMatch(/^BEGIN:VCALENDAR\r\n[\s\S]*END:VCALENDAR\r\n$/);
});

it("reads the lists as sites write them", () => {
  const read = (cells: Values) => {
    const keys = Object.keys(cells);
    return readChannelList(
      [Object.values(cells) as Cell[]],
      Object.fromEntries(keys.map((key, index) => [key, index]))
    )[0];
  };
  const base = {
    reference: 41,
    name: "Ada Kaya",
    arrival: "24.12.2026",
    departure: "2026-12-26T00:00:00",
  };
  const priceOf = (price: Cell, more: Values = {}) => {
    const row = read({ ...base, price, ...more });
    return row?.problem ?? row?.rooms[0]?.total;
  };
  const unread = "Tutar okunamadı; yalnız Türk lirası tutar alınır.";
  expect(
    ["1.234,56 TL", "TRY 1,234.56", "₺1234.5", "1.250", 4_500.5, null].map(
      (price) => priceOf(price)
    )
  ).toEqual([123_456, 123_456, 123_450, 125_000, 450_050, null]);
  expect(
    ["120 EUR", "TL", -5, "99999999999999"].map((price) => priceOf(price))
  ).toEqual([unread, unread, unread, unread]);
  expect(priceOf(100, { currency: "EUR" })).toBe(unread);
  expect(priceOf(100, { currency: "TRY" })).toBe(10_000);
  const problem = (more: Values) => read({ ...base, ...more })?.problem;
  expect([
    problem({ arrival: "yarın" }),
    problem({ departure: null }),
    problem({ departure: "24.12.2026" }),
    problem({ rooms: 900 }),
    problem({ adults: 90 }),
    problem({ name: " " }),
    problem({ reference: "x".repeat(41) }),
  ]).toEqual([
    "Giriş günü okunamadı.",
    "Çıkış günü okunamadı.",
    "Çıkış günü girişten sonra değil.",
    "Oda sayısı okunamadı.",
    "Yetişkin sayısı okunamadı.",
    "Misafirin adı yok.",
    "Rezervasyon no okunamadı.",
  ]);
  const two = read({
    ...base,
    roomType: "Standart, Suit",
    rooms: "2 oda",
    adults: 5,
    children: 2,
    childAges: "4, 11, 40",
    price: 1_001,
    note: "Geç gelecek",
    email: "ada@example.com",
  });
  expect(two).toMatchObject({
    note: "Geç gelecek",
    email: "ada@example.com",
    rooms: [
      { name: "Standart", adults: 3, childAges: [4], total: 50_050 },
      { name: "Suit", adults: 2, childAges: [11], total: 50_050 },
    ],
  });
  expect(read({ ...base, children: 1 })?.note).toBe(
    "1 çocuk (yaşı listede yok)"
  );
  // Rows of one number are one booking; a room given up of it is left out.
  const rows = [
    [7, "Ada Kaya", "24.12.2026", "26.12.2026", "ok"],
    [7, "Ada Kaya", "24.12.2026", "27.12.2026", "ok"],
    [7, "Ada Kaya", "24.12.2026", "28.12.2026", "cancelled"],
    [null, "Toplam", null, null, null],
  ];
  const [one, ...others] = readChannelList(rows, {
    reference: 0,
    name: 1,
    arrival: 2,
    departure: 3,
    status: 4,
  });
  expect(others).toEqual([]);
  expect(one?.rooms.map(({ departureOn }) => departureOn)).toEqual([
    "2026-12-26",
    "2026-12-27",
  ]);
  expect(one?.isCancelled).toBe(false);
});

it("takes any room name for the one type of a house that has no other", () => {
  const house = openHouse();
  const only = house.type("Oda");
  house.room(only, "1");
  const channel = house.add("channels.channel", { name: "Örnek Site" });
  const cells: Partial<Record<(typeof KEYS)[number], Cell>> = {
    reference: "A1",
    name: "Veli Can",
    arrival: on(1),
    departure: on(2),
    roomType: "Double Room, Sea View",
    price: "2.500,00 TL",
    status: "ok",
  };
  const { roomNames } = house.call<{ roomNames: Values[] }>(
    "channels.import.preview",
    {
      channel: channel.id,
      fileName: "liste.xlsx",
      rows: [KEYS.map((key) => cells[key] ?? null)],
      mapping: MAPPING,
    }
  );
  expect(roomNames).toEqual([
    { name: "Double Room, Sea View", roomType: only.id },
  ]);
});

const calendar = (...events: readonly (readonly string[])[]): string =>
  [
    "BEGIN:VCALENDAR",
    "PRODID:-//Site//EN",
    ...events.flatMap((lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"]),
    "END:VCALENDAR",
    "",
  ].join("\r\n");

it("reads a site's calendar file as a list of its one room", () => {
  const sheet = calendarSheet(
    calendar(
      [
        "UID:1418fb94e984-0123456789abcdef0123456789abcdef@site.example",
        "DTSTART;VALUE=DATE:20261224",
        "DTEND;VALUE=DATE:20261227",
        "SUMMARY:Reserved",
        "DESCRIPTION:Reservation URL: https://www.site.example/hosting/reservatio",
        " ns/details/HMAB12\\nPhone (Last 4 Digits): 1020",
      ],
      [
        "UID:77",
        "DTSTART;VALUE=DATE:20261230",
        "SUMMARY:CLOSED - Not available",
      ],
      [
        "UID:78",
        "DTSTART:20261231T220000Z",
        "DTEND;TZID=Europe/Istanbul:20270103T120000",
        "SUMMARY:Ada Kaya\\, 2 kişi",
        "STATUS:CANCELLED",
      ],
      ["DTSTART:yarın", "??"]
    ),
    "Suit, deniz (2).ics"
  );
  expect(sheet?.rows).toEqual([
    [
      "HMAB12",
      "İsimsiz misafir",
      "2026-12-24",
      "2026-12-27",
      "Suit  deniz",
      null,
      "Reservation URL: https://www.site.example/hosting/reservations/details/HMAB12\nPhone (Last 4 Digits): 1020",
    ],
    [
      "77",
      "Kapalı geceler",
      "2026-12-30",
      "2026-12-31",
      "Suit  deniz",
      null,
      null,
    ],
    [
      "78",
      "Ada Kaya, 2 kişi",
      "2027-01-01",
      "2027-01-03",
      "Suit  deniz",
      "CANCELLED",
      null,
    ],
    ["", "İsimsiz misafir", null, null, "Suit  deniz", null, null],
  ]);
  const named = calendarSheet(
    "BEGIN:VCALENDAR\nX-WR-CALNAME:Suit\nX-WR-CALNAME:\nBEGIN:VEVENT\nUID:0123456789abcdef0123456789abcdef0123456789abcdef\nEND:VEVENT\nEND:VCALENDAR",
    "a.ics"
  );
  expect(named?.rows[0]?.[4]).toBe("Suit");
  expect(named?.rows[0]?.[0]).toHaveLength(40);
  expect(calendarSheet("Ad;Soyad", "liste.csv")).toBeNull();
});

it("takes a calendar's reservations once, each in the room of its file", () => {
  const house = channelHouse();
  const stay = (uid: string, from: number, to: number, summary: string) => [
    `UID:${uid}`,
    `DTSTART;VALUE=DATE:${on(from).replaceAll("-", "")}`,
    `DTEND;VALUE=DATE:${on(to).replaceAll("-", "")}`,
    `SUMMARY:${summary}`,
  ];
  const sheet = calendarSheet(
    calendar(
      stay("c-1", 1, 3, "Reserved"),
      stay("c-2", 5, 7, "Dolu"),
      stay("c-0", -5, -3, "Reserved")
    ),
    "Suit.ics"
  );
  const rows = (sheet?.rows ?? []) as Cell[][];
  const more = {
    fileName: "Suit.ics",
    mapping: suggestColumns(sheet?.headers ?? []),
  };
  const { roomNames, rows: listed } = house.preview(rows, more);
  expect(roomNames).toEqual([{ name: "Suit", roomType: house.suite.id }]);
  expect(listed.map(({ kind, reference }) => [reference, kind])).toEqual([
    ["c-1", "new"],
    ["c-2", "new"],
    ["c-0", "past"],
  ]);
  expect(house.commit(rows, ["c-1"], more)).toMatchObject({ opened: 1 });
  expect(house.byReference("c-1")).toMatchObject({
    contact_name: "İsimsiz misafir",
  });
  expect(
    house.preview(rows, more).rows.find(({ reference }) => reference === "c-1")
      ?.kind
  ).toBe("same");
});
