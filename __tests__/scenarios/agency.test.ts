// Acentas: their contracts, their own prices, the rooms kept for them and what they owe (engine
// document sections 3.4/3, 5.2 `agency` and 12 S04, S15).
import { expect, it } from "vitest";

import { on, openHouse, smallHotel, tl } from "../support/house";
import type { House, Row, Values } from "../support/house";

type Hotel = ReturnType<typeof smallHotel>;

const agencyHouse = (house: Hotel = smallHotel()) => {
  const agency = house.add("party.account", {
    name: "Örnek Tur",
    kind: "agency",
    phone: null,
  });
  const draft = (values: Values = {}): Row =>
    house.add("agency.contract", {
      account: agency.id,
      name: "Kış",
      starts_on: on(0),
      ends_on: on(60),
      ...values,
    });
  const priced = (
    contract: Row,
    price: number,
    line: Values = {},
    effectiveFrom = on(0),
    /** Prices beside the first: another season's. */
    more: readonly Values[] = []
  ): void => {
    const saved = house.call<Row>("pricing.tariff.save", {
      contract: contract.id,
      effectiveFrom,
      version: null,
      lines: [house.standard, house.suite].flatMap(({ id }) =>
        [{}, ...more].map((other) => ({
          roomTypeId: id,
          board: "BB",
          season: null,
          price: tl(price),
          weekend: null,
          single: null,
          extra: tl(500),
          minNights: 1,
          ...line,
          ...other,
        }))
      ),
    });
    house.call("pricing.tariff.publish", {
      revision: saved.id,
      version: saved.version,
    });
  };
  /** A contract in force at one price a night. */
  const inForce = (price: number, values: Values = {}): Row => {
    const contract = draft(values);
    priced(contract, price);
    house.call("agency.contract.activate", { contract: contract.id });
    return contract;
  };
  const allot = (
    contract: Row,
    rooms: number | null,
    [from, to]: readonly [number, number] = [0, 60],
    roomType = house.standard
  ): number =>
    house.call<{ nights: number }>("agency.allotment.setRange", {
      contract: contract.id,
      roomType: roomType.id,
      from: on(from),
      to: on(to),
      rooms,
    }).nights;
  const terms = (contract: Row, more: Values): void => {
    house.call("agency.contract.terms", {
      contract: contract.id,
      version: house.get("agency.contract", contract.id).version,
      childRates: [],
      earlyBooking: [],
      ...more,
    });
  };
  const freeOf = (from: number, nights = 1, contract: Row | null = null) =>
    house.call<
      {
        id: string;
        free: number;
        allotment: number | null;
        isHeld: boolean;
        prices: { total: number }[];
      }[]
    >("rooms.availability", {
      arrivalOn: on(from),
      departureOn: on(from + nights),
      adults: 2,
      contract: contract?.id ?? null,
    })[0];
  return {
    ...house,
    agency,
    allot,
    draft,
    freeOf,
    inForce,
    priced,
    terms,
    total: (booking: Row): number => house.firstRoom(booking).total,
  };
};

it("sells by a contract in force alone, at its own prices", () => {
  const house = agencyHouse();
  const contract = house.draft();
  expect(contract).toMatchObject({
    code: "KT-000001",
    title: "Örnek Tur · Kış",
    state: "draft",
    rate_mode: "net",
    commission_pct: null,
    release_days: 7,
  });
  const ask = { contactName: "Ece", channel: "phone" };
  const stay = house.want(house.standard, 20, 2);
  expect(
    house.issue("bookings.create", {
      ...ask,
      contract: contract.id,
      rooms: [stay],
    })
  ).toMatchObject({ code: "WRONG_STATUS", fields: [{ field: "contract" }] });
  expect(
    house.issue("agency.contract.activate", { contract: contract.id })
  ).toMatchObject({ code: "WRONG_STATUS", details: { reason: "noPrices" } });
  house.priced(contract, 2_000);
  house.call("agency.contract.activate", { contract: contract.id });
  expect(
    house.world.refusal("agency.contract.activate", { contract: contract.id })
  ).toBe("WRONG_STATUS");
  const booking = house.book([stay], {
    contract: contract.id,
    voucherNo: "V-77",
  });
  expect(booking).toMatchObject({
    channel: "agency",
    contract: contract.id,
    contract_title: "Örnek Tur · Kış",
    total: tl(4_000),
  });
  // The house's own price is the house's own.
  expect(house.total(house.book([stay]))).toBe(tl(6_000));
  expect(
    house.list("bookings.booking", { search: "v-77" }).rows.map(({ id }) => id)
  ).toEqual([booking.id]);
  expect(
    house.list("bookings.booking", { filters: { contract: [contract.id] } })
      .total
  ).toBe(1);
  house.call("agency.contract.end", { contract: contract.id });
  expect(
    house.world.refusal("agency.contract.end", { contract: contract.id })
  ).toBe("WRONG_STATUS");
  expect(house.get("agency.contract", contract.id)["state"]).toBe("ended");
  // What was sold stays sold, and is changed at the contract's prices.
  const { id, version } = house.firstRoom(booking);
  house.call("bookings.changeRoom", {
    ...stay,
    departureOn: on(23),
    bookingRoom: id,
    version,
  });
  expect(house.total(booking)).toBe(tl(6_000));
});

it("keeps its days: no price outside them unless one is agreed", () => {
  const house = agencyHouse();
  const contract = house.inForce(2_000, { ends_on: on(22) });
  const ask = { contactName: "Ece", channel: "agency", contract: contract.id };
  expect(
    house.issue("bookings.create", {
      ...ask,
      rooms: [house.want(house.standard, 22, 2)],
    })
  ).toMatchObject({
    code: "INVALID",
    fields: [{ field: "rooms.0.contract" }],
    details: { reason: "contractDays" },
  });
  // The last night is in it.
  expect(
    house.total(
      house.book([house.want(house.standard, 21, 2)], { contract: contract.id })
    )
  ).toBe(tl(4_000));
  expect(
    house.total(
      house.book(
        [
          house.want(house.standard, 22, 2, {
            manual: { total: tl(4_100), reason: "Acentayla konuşuldu" },
          }),
        ],
        { contract: contract.id }
      )
    )
  ).toBe(tl(4_100));
  expect(house.freeOf(30, 1, contract)?.prices).toEqual([]);
  house.clock.now += 40 * 86_400_000;
  expect(house.get("agency.contract", contract.id)["state"]).toBe("expired");
  expect(
    house.list("agency.contract", { filters: { state: ["expired"] } }).total
  ).toBe(1);
  expect(house.list("agency.contract", { search: "örnek kış" }).total).toBe(1);
  expect(house.list("agency.contract", { search: "yaz" }).total).toBe(0);
});

// S04.
it("keeps an agency's rooms until their release day, and no more than those", () => {
  const house = agencyHouse();
  const contract = house.inForce(2_000);
  expect(house.allot(contract, 2)).toBe(61);
  expect(house.allot(contract, 2)).toBe(0);
  const stay = house.want(house.standard, 20, 2);
  // Two of the three rooms are the agency's: one is left for everybody else.
  expect(house.freeOf(20)).toMatchObject({ free: 1, allotment: null });
  expect(house.freeOf(20, 1, contract)).toMatchObject({
    free: 2,
    allotment: 2,
    prices: [{ total: tl(2_000) }],
  });
  house.book([stay]);
  expect(house.freeOf(20)).toMatchObject({ free: 0, isHeld: true });
  expect(
    house.issue("bookings.create", {
      contactName: "Ece",
      channel: "phone",
      rooms: [stay],
    })
  ).toMatchObject({
    code: "BLOCKED",
    message: expect.stringContaining("kontenjanında") as string,
    details: { reason: "soldOut", nights: [on(20), on(21)] },
  });
  house.book([stay], { contract: contract.id });
  const second = house.book([stay], { contract: contract.id });
  expect(house.freeOf(20, 1, contract)).toMatchObject({ allotment: 0 });
  expect(house.freeOf(20)).toMatchObject({ free: 0, isHeld: false });
  // The third is refused although the house may have a room; with a reason it is written.
  house.call("bookings.cancel", {
    booking: second.id,
    reason: "Acenta vazgeçti",
  });
  house.allot(contract, 1);
  expect(house.freeOf(20)).toMatchObject({ free: 1 });
  const third = {
    contactName: "Ece",
    channel: "agency",
    contract: contract.id,
    rooms: [stay],
  };
  expect(house.issue("bookings.create", third)).toMatchObject({
    code: "BLOCKED",
    fields: [{ field: "rooms.0.overbookReason" }],
    details: { reason: "allotment", nights: [on(20), on(21)] },
  });
  const over = house.call<Row>("bookings.create", {
    ...third,
    rooms: [{ ...stay, overbookReason: "Acentanın sözü var" }],
  });
  expect(over["is_overbooked"]).toBe(true);
  // A stay that is changed keeps the nights it has, and asks only for the new ones.
  const room = house.firstRoom(over);
  const change = { ...stay, bookingRoom: room.id, version: room.version };
  house.call("bookings.changeRoom", { ...change, adults: 1 });
  house.call("bookings.changeRoom", {
    ...change,
    version: house.firstRoom(over).version,
    departureOn: on(23),
  });
  // The night it took is the last the contract had.
  expect(
    house.issue("bookings.create", {
      ...third,
      rooms: [house.want(house.standard, 22, 1)],
    }).details
  ).toMatchObject({ reason: "allotment", nights: [on(22)] });
  // Seven days before, what is not sold is everybody's.
  const other = house.freeOf(40);
  expect(other).toMatchObject({ free: 2 });
  house.clock.now += 33 * 86_400_000;
  expect(house.freeOf(40)).toMatchObject({ free: 3 });
  house.call("agency.contract.end", { contract: contract.id });
  expect(house.freeOf(45)).toMatchObject({ free: 3 });
});

it("takes the early booking discount of the day it was booked", () => {
  const house = agencyHouse();
  const contract = house.inForce(1_999.99);
  house.terms(contract, {
    earlyBooking: [
      { until: on(5), percent: 5 },
      { until: on(0), percent: 10 },
    ],
    childRates: [{ to: 9, percent: 0 }],
  });
  const stay = house.want(house.standard, 20, 1);
  const first = house.book([stay], { contract: contract.id });
  expect(house.total(first)).toBe(179_999);
  // By the house's rule a child of eight pays half; by the contract's nothing.
  expect(
    house.total(
      house.book([{ ...stay, childAges: [8] }] as never, {
        contract: contract.id,
      })
    )
  ).toBe(179_999);
  house.days(1);
  expect(house.total(house.book([stay], { contract: contract.id }))).toBe(
    189_999
  );
  house.days(5);
  const late = house.book([house.want(house.suite, 20, 1)], {
    contract: contract.id,
  });
  expect(house.total(late)).toBe(199_999);
  // A night added later is still of the day it was booked on.
  const { id, version } = house.firstRoom(first);
  house.call("bookings.changeRoom", {
    ...stay,
    departureOn: on(22),
    bookingRoom: id,
    version,
  });
  expect(house.total(first)).toBe(2 * 179_999);
});

// S15.
it("writes the rooms on the agency's account and the extras on the guest's", () => {
  const house = agencyHouse();
  house.setting("folio.lodgingTax", []);
  const contract = house.inForce(2_000);
  const booking = house.book([house.want(house.standard, 0, 3)], {
    contract: contract.id,
    contactName: "Ece Karaca",
  });
  expect(
    house.call<{ isAgencyPaid: boolean }>("bookings.detail", {
      booking: booking.id,
    }).isAgencyPaid
  ).toBe(true);
  const stay = house.checkIn(booking, house.rooms[0], [
    house.person("Ece Karaca"),
  ]);
  house.days(3);
  house.call("folio.post", {
    booking: booking.id,
    description: "Minibar",
    unitPrice: 1_000_000,
  });
  house.checkOut([stay]);
  const [guest, agency] = house.call<Row[]>("folio.ofBooking", {
    booking: booking.id,
  });
  expect(guest).toMatchObject({ charged: tl(100), is_closed: true });
  expect(agency).toMatchObject({
    guest: house.agency.id,
    charged: tl(6_000),
    is_closed: false,
  });
  house.call("folio.close", { folio: agency?.id });
  const owed = (): unknown =>
    house.get("party.account", house.agency.id)["balance"];
  expect(owed()).toBe(tl(6_000));
  house.call("billing.collect", {
    guest: house.agency.id,
    amount: tl(2_500),
    method: "wire_transfer",
  });
  expect(owed()).toBe(tl(3_500));
});

it("takes the agency's share off its account, and none off a guest who pays", () => {
  const house = agencyHouse();
  house.setting("folio.lodgingTax", []);
  const contract = house.inForce(1_000.05, {
    rate_mode: "commission",
    commission_pct: 1_250,
  });
  const book = (from: number): Row =>
    house.book([house.want(house.standard, from, 2)], {
      contract: contract.id,
    });
  const [paid, given] = [book(0), book(0)];
  house.checkIn(paid, house.rooms[0]);
  house.call("folio.route", { booking: given.id, kind: "room", guest: null });
  house.checkIn(given, house.rooms[1]);
  // A later contract does not change what was agreed.
  house.change("agency.contract", contract, { commission_pct: 2_000 });
  house.days(2);
  house.call("folio.postNights");
  const linesOf = (booking: Row) => {
    const accounts = house.call<Row[]>("folio.ofBooking", {
      booking: booking.id,
    });
    return accounts.map(({ charged }) => charged);
  };
  // 100005 less 12,5%: 87504 a night.
  expect(linesOf(paid)).toEqual([0, 175_008]);
  expect(linesOf(given)).toEqual([200_010, 0]);
  expect(house.detail(paid).booking["total"]).toBe(200_010);
  expect(
    house.report("agency-sales", {
      period: { from: on(0), to: on(1) },
    }).rows
  ).toEqual([
    expect.objectContaining({
      agency: "Örnek Tur",
      bookings: 2,
      nights: 4,
      gross: 400_020,
      commission: 50_004,
      net: 350_016,
      allotted: 0,
      usage: null,
    }),
  ]);
  // What is kept of a booking given up is the agency's to pay, its share taken off.
  house.setting("bookings.cancelRule", { freeDays: 30, nights: 1 });
  const dropped = book(10); // at the share of today, a fifth
  const { fee } = house.call<{ fee: number }>("bookings.cancel.preview", {
    booking: dropped.id,
  });
  expect(fee).toBe(80_004);
  house.call("bookings.cancelWithFee", {
    booking: dropped.id,
    reason: "Acenta vazgeçti",
    fee,
  });
  expect(linesOf(dropped)).toEqual([0, 80_004]);
});

it("counts of a guest who left early only the nights the agency owes", () => {
  const house = agencyHouse();
  house.setting("folio.lodgingTax", []);
  const contract = house.inForce(1_000, {
    rate_mode: "commission",
    commission_pct: 1_000,
  });
  house.allot(contract, 2);
  const book = () =>
    house.book([house.want(house.standard, 0, 5)], { contract: contract.id });
  const sales = () =>
    house.report("agency-sales", { period: { from: on(0), to: on(10) } })
      .rows[0];
  const soldOn = (): number[] =>
    house
      .call<{ nights: { cells: { sold: number }[] }[] }>(
        "agency.allotment.usage",
        { contract: contract.id, from: on(0), days: 5 }
      )
      .nights.map(({ cells }) => cells[0]?.sold ?? 0);
  const owed = (booking: Row): unknown =>
    house.call<Row[]>("folio.ofBooking", { booking: booking.id })[1]?.[
      "charged"
    ];
  // Gone on the day they came: the first night is charged, so it was sold.
  const short = book();
  house.checkOut([house.checkIn(short, house.rooms[0])]);
  expect(owed(short)).toBe(tl(900));
  expect(sales()).toMatchObject({ nights: 1, net: tl(900), used: 1 });
  expect(soldOn()).toEqual([1, 0, 0, 0, 0]);

  const early = book();
  const stay = house.checkIn(early, house.rooms[1]);
  expect(sales()).toMatchObject({ nights: 6, gross: tl(6_000) });
  house.days(2);
  house.checkOut([stay]);
  expect(owed(early)).toBe(tl(1_800));
  expect(sales()).toMatchObject({
    bookings: 2,
    nights: 3,
    gross: tl(3_000),
    commission: tl(300),
    net: tl(2_700),
    used: 3,
  });
  expect(soldOn()).toEqual([2, 1, 0, 0, 0]);
  // The nights given back are the agency's to sell again.
  expect(house.freeOf(2, 1, contract)).toMatchObject({ allotment: 2 });
});

it("moves a booking to another contract, priced again unless a price was agreed", () => {
  const house = agencyHouse();
  const [cheap, dear] = [house.inForce(2_000), house.inForce(2_500)];
  house.allot(dear, 1);
  const stay = house.want(house.standard, 20, 1);
  const booking = house.book(
    [
      stay,
      { ...stay, manual: { total: tl(1_500), reason: "Pazarlık" } } as never,
    ],
    { channel: "phone" }
  );
  const move = (contract: Row | null) =>
    house.answer<{ ok: boolean; code?: string }>("bookings.booking:save", {
      id: booking.id,
      version: house.get("bookings.booking", booking.id).version,
      contract: contract?.id ?? null,
    });
  move(cheap);
  expect(house.detail(booking)).toMatchObject({
    booking: { channel: "agency", total: tl(3_500) },
    rooms: [{ total: tl(2_000) }, { total: tl(1_500) }],
  });
  // Its two rooms are more than the other contract has.
  expect(move(dear)).toMatchObject({ ok: false, code: "CONFLICT" });
  house.allot(dear, 2);
  move(dear);
  expect(house.detail(booking).booking["total"]).toBe(tl(4_000));
  move(null);
  expect(house.detail(booking).booking).toMatchObject({
    contract: null,
    total: tl(4_500),
  });
  house.call("folio.open", { booking: booking.id });
  expect(move(cheap)).toMatchObject({ ok: false, code: "WRONG_STATUS" });
});

it("shows what is allotted, sold and released, night by night", () => {
  const house = agencyHouse();
  const contract = house.inForce(2_000, { starts_on: on(1), ends_on: on(30) });
  house.allot(contract, 2, [1, 30]);
  house.allot(contract, null, [9, 9]);
  house.allot(contract, 0, [10, 10]);
  house.book([house.want(house.standard, 8, 2)], { contract: contract.id });
  const usage = house.call<{
    types: { id: string; name: string; rooms: number }[];
    nights: {
      on: string;
      isReleased: boolean;
      cells: { rooms: number | null; sold: number }[];
    }[];
  }>("agency.allotment.usage", {
    contract: contract.id,
    from: on(0),
    days: 12,
  });
  expect(usage.types.map(({ name }) => name)).toEqual(["Standart", "Suit"]);
  expect(usage.nights[0]?.on).toBe(on(1));
  expect(
    usage.nights
      .slice(6, 10)
      .map(({ cells, isReleased }) => [
        isReleased,
        cells[0]?.rooms,
        cells[0]?.sold,
      ])
  ).toEqual([
    [true, 2, 0],
    [false, 2, 1],
    [false, null, 1],
    [false, 0, 0],
  ]);
  // A type no longer sold stays while something of it is allotted or was sold.
  for (const type of [house.standard, house.suite])
    house.change("rooms.room-type", type, { active: false });
  house.allot(contract, 1, [3, 3], house.suite);
  expect(
    house
      .call<{
        types: { name: string }[];
      }>("agency.allotment.usage", {
        contract: contract.id,
        from: on(1),
        days: 12,
      })
      .types.map(({ name }) => name)
  ).toEqual(["Standart", "Suit"]);
  expect(
    house.report("agency-sales", { period: { from: null, to: null } }).rows
  ).toHaveLength(1);
  const [row] = house.report("agency-sales", {
    period: { from: on(8), to: on(9) },
  }).rows;
  expect(row).toMatchObject({ nights: 2, allotted: 2, used: 1, usage: 5_000 });
  const refused = (input: Values): unknown =>
    house.issue("agency.allotment.setRange", {
      contract: contract.id,
      roomType: house.standard.id,
      from: on(2),
      to: on(3),
      rooms: 1,
      ...input,
    }).fields[0]?.field;
  expect([
    refused({ to: on(1) }),
    refused({ from: on(0) }),
    refused({ to: on(31) }),
    refused({ rooms: 4 }),
    refused({ roomType: "none", rooms: 1 }),
  ]).toEqual(["to", "from", "to", "rooms", "rooms"]);
});

it("refuses what a contract cannot be", () => {
  const house = agencyHouse();
  const company = house.add("party.account", {
    name: "Firma",
    kind: "company",
    phone: null,
  });
  const base = {
    account: house.agency.id,
    name: "Yaz",
    starts_on: on(0),
    ends_on: on(9),
  };
  const field = (values: Values): unknown =>
    house.issue("agency.contract:save", { ...base, ...values }).fields[0]
      ?.field;
  expect([
    field({ account: company.id }),
    field({ ends_on: on(0) }),
    field({ rate_mode: "commission" }),
  ]).toEqual(["account", "ends_on", "commission_pct"]);
  const contract = house.inForce(2_000);
  expect(
    [
      {
        childRates: [
          { to: 6, percent: 0 },
          { to: 6, percent: 1 },
        ],
      },
      {
        earlyBooking: [
          { until: on(1), percent: 5 },
          { until: on(1), percent: 6 },
        ],
      },
    ].map(
      (more) =>
        house.issue("agency.contract.terms", {
          contract: contract.id,
          version: 1,
          childRates: [],
          earlyBooking: [],
          ...more,
        }).fields[0]?.field
    )
  ).toEqual(["childRates.1.to", "earlyBooking.1.until"]);
  // Without a rule of its own the house's holds, and a contract unsold goes with its nights.
  const spare = house.draft();
  house.allot(spare, 1);
  expect(house.remove("agency.contract", spare)).toBeUndefined();
  house.book([house.want(house.standard, 20, 1)], { contract: contract.id });
  expect(house.remove("agency.contract", contract)).toBe("CONFLICT");
  const other = house.add("party.account", {
    name: "Başka Tur",
    kind: "agency",
    phone: null,
  });
  expect(
    house.issue("agency.contract:save", {
      id: contract.id,
      version: house.get("agency.contract", contract.id).version,
      account: other.id,
    }).code
  ).toBe("CONFLICT");
  expect(house.remove("party.account", house.agency)).toBe("CONFLICT");
  expect(
    house.world.refusal("agency.contract.detail", { contract: "none" })
  ).toBe("NOT_FOUND");
  expect(
    house.call("agency.contract.detail", { contract: contract.id })
  ).toMatchObject({
    hasPrices: true,
    isPriceDraft: false,
    pricesFrom: on(0),
    childRates: [],
  });
});

it("prints what was agreed, and tells the agency's guest no price", () => {
  const house = agencyHouse();
  const contract = house.inForce(2_000, {
    rate_mode: "commission",
    commission_pct: 1_500,
  });
  house.terms(contract, {
    earlyBooking: [{ until: on(5), percent: 10 }],
    childRates: [{ to: 6, percent: 0 }],
  });
  house.allot(contract, 2, [0, 20]);
  const print = (output: string, record: string): string =>
    house
      .call<{ html: string }>("outputs.render", { output, record })
      .html.replace(/<[^>]*>/g, " ");
  const summary = print("contract-summary", contract.id);
  expect(
    house.call<{ fileName: object }>("outputs.render", {
      output: "contract-summary",
      record: contract.id,
    }).fileName
  ).toMatchObject({ of: "Örnek Tur", document: "Kontrat özeti" });
  for (const text of ["Örnek Tur", "Standart", "2.000,00 TL", "%15", "%10"])
    expect(summary).toContain(text);
  // A net contract with a season of its own, one price alone and the house's rule for children.
  house.setting("pricing.seasons", [
    { code: "yaz", name: "Yaz", from: "06-15", to: "09-15" },
  ]);
  const plain = house.draft({ name: "Yaz" });
  expect(
    house.call("agency.contract.detail", { contract: plain.id })
  ).toMatchObject({ hasPrices: false, pricesFrom: null });
  expect(print("contract-summary", plain.id)).toContain("Net: acenta");
  house.priced(plain, 1_000, { season: "yaz", extra: null }, on(0), [
    { season: null },
  ]);
  house.setting("pricing.childRates", [{ to: 12, percent: 50 }]);
  const seasonal = print("contract-summary", plain.id);
  for (const text of [
    "Yaz",
    "Sezon dışı",
    "–",
    "12 yaşa kadar ek kişi fiyatından %50",
  ])
    expect(seasonal).toContain(text);
  house.setting("pricing.childRates", []);
  expect(print("contract-summary", plain.id)).toContain(
    "Ek kişi gibi hesaplanır."
  );
  house.setting("pricing.seasons", []);
  house.terms(plain, {
    earlyBooking: [
      { until: on(9), percent: 5 },
      { until: on(5), percent: 10 },
    ],
    childRates: [
      { to: 12, percent: 50 },
      { to: 6, percent: 0 },
    ],
  });
  expect(print("contract-summary", plain.id)).toContain(
    "6 yaşa kadar ücretsiz"
  );
  const stay = house.want(house.standard, 20, 1);
  const booking = house.book([stay], { contract: contract.id });
  const told = print("confirmation", booking.id);
  expect(told).toContain("Oda ücretini acentanıza ödersiniz.");
  expect(told).not.toContain("1.800");
  expect(print("confirmation", house.book([stay]).id)).toContain("3.027,27");
});

it("has the agency's reports in a hotel alone", () => {
  const listed = (house: House): string[] =>
    house
      .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
      .flatMap(({ reports }) => reports.map(({ id }) => id));
  expect(listed(openHouse())).toContain("agency-sales");
  const house = openHouse();
  house.call("core.businessType.apply", { businessType: "boutique" });
  expect(listed(house)).not.toContain("agency-sales");
});
