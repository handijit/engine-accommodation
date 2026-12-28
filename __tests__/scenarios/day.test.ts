// The house's days (engine document section 0): every row carries its real day and hour, the
// night a guest buys is told apart from it, and a day that is over is closed once, whole.
import { nightChoices, usualNight } from "@handijitcom/engine-accommodation";
import { describe, expect, it, vi } from "vitest";

import { DAY, on, openHouse, smallHotel, tl } from "../support/house";
import type { House, Row, Values } from "../support/house";

const HOUR = 3_600_000;
/** 00:30 at the desk, so many days after the first. */
const afterMidnight = (house: House, day = 1): void => {
  house.clock.now = Date.parse(`${on(day)}T00:30:00+03:00`);
};
const midday = (house: House, day: number): void => {
  house.clock.now = Date.parse(`${on(day)}T12:30:00+03:00`);
};
const read = (house: House) => {
  house.call("folio.postNights");
  return house.call<Values & { day: string; waiting: number; figures: Values }>(
    "nightaudit.read"
  );
};
const close = (house: House, day: string, more: Values = {}) =>
  house.call<{ id: string; left: number }>("nightaudit.close", {
    day,
    ...more,
  });
const refusal = (house: House, day: string) =>
  house.issue("nightaudit.close", { day });
const report = (house: House, id: string): string =>
  house.call<{ html: string }>("outputs.render", {
    output: "audit-report",
    record: id,
  }).html;
const enter = (house: House, booking: Row, room: Row, more: Values = {}) =>
  house.call<{ stay: string }>("stays.checkIn", {
    bookingRoom: house.firstRoom(booking).id,
    room: room.id,
    guests: [house.person()],
    ...more,
  }).stay;
const account = (house: House, booking: Row): Row =>
  house.call<Row[]>("folio.ofBooking", { booking: booking.id })[0] as Row;
const linesOf = (house: House, booking: Row) =>
  house.call<{ lines: Row[] }>("folio.detail", {
    folio: account(house, booking).id,
  }).lines;
const post = (house: House, booking: Row, more: Values = {}) =>
  house.call<{ line: string }>("folio.post", {
    booking: booking.id,
    description: "Minibar",
    unitPrice: tl(250) * 100,
    ...more,
  });
const stayRow = (house: House, stay: string) =>
  house.read<Values>(
    "SELECT entered_on, night_from, checked_in_at FROM accommodation_stay WHERE id = ?",
    stay
  )[0];
const offers = (house: House, booking: Row) =>
  house.call<{
    nights: (Values & { night: string; total: number | null })[];
    usual: string | null;
    whyNotPrevious: string | null;
  }>("stays.checkIn.read", { bookingRoom: house.firstRoom(booking).id });

describe("the night a guest enters for", () => {
  it("is the one before at 00:30: its price and its place, at the real hour", () => {
    const house = smallHotel();
    const [room] = house.rooms;
    const late = house.book([house.want(house.standard, 0, 2)]);
    afterMidnight(house);
    expect(offers(house, late)).toMatchObject({
      usual: "previous",
      whyNotPrevious: null,
      nights: [
        { night: "previous", arrivalOn: DAY, departureOn: on(2) },
        { night: "tonight", arrivalOn: on(1), departureOn: on(2) },
      ],
    });
    const stay = enter(house, late, room);
    expect(stayRow(house, stay)).toEqual({
      entered_on: on(1),
      night_from: DAY,
      checked_in_at: expect.stringMatching(/^2026-12-22T21:30/) as string,
    });
    // The police are told of the hour they came.
    expect(
      house.list("stays.notice", {}).rows.map(({ due_on: due }) => due)
    ).toEqual([on(1)]);
    house.call("folio.postNights");
    expect(
      linesOf(house, late).map(({ about, business_date: day, amount }) => [
        about,
        day,
        amount,
      ])
    ).toEqual([
      ["room", DAY, tl(3_000)],
      ["lodging_tax", DAY, expect.any(Number)],
    ]);
    expect(
      house.report("occupancy", {
        period: { from: DAY, to: DAY },
        by: "day",
      }).rows
    ).toMatchObject([{ sold: 1 }]);
  });

  it("moves a guest who walks in back a night, and adds one to who had booked", () => {
    const house = smallHotel();
    const [room, other, third] = house.rooms;
    afterMidnight(house);
    const walkIn = house.book([house.want(house.standard, 1, 1)], {
      channel: "walk_in",
    });
    enter(house, walkIn, room);
    expect(house.firstRoom(walkIn)).toMatchObject({
      arrival_on: DAY,
      departure_on: on(1),
      total: tl(3_000),
    });
    const booked = house.book([house.want(house.standard, 1, 1)]);
    expect(offers(house, booked).nights.map(({ total }) => total)).toEqual([
      tl(6_000),
      tl(3_000),
    ]);
    enter(house, booked, other);
    expect(house.firstRoom(booked)).toMatchObject({
      arrival_on: DAY,
      departure_on: on(2),
    });
    // The desk may say otherwise.
    const tonight = house.book([house.want(house.standard, 0, 3)]);
    const stay = enter(house, tonight, third, { night: "tonight" });
    expect(stayRow(house, stay)).toMatchObject({ night_from: on(1) });
    expect(house.firstRoom(tonight)).toMatchObject({
      arrival_on: on(1),
      total: tl(6_000),
    });
  });

  it("is tonight from six, and asked while the day before is open", () => {
    const house = smallHotel();
    const late = house.book([house.want(house.standard, 0, 2)]);
    house.clock.now = Date.parse(`${on(1)}T06:00:00+03:00`);
    expect(offers(house, late)).toMatchObject({ usual: "tonight" });
    // One booked for that night alone has no other.
    const gone = house.book([house.want(house.standard, 0, 1)]);
    expect(offers(house, gone)).toMatchObject({
      usual: "previous",
      nights: [{ night: "previous" }],
    });
    expect(
      house.issue("stays.checkIn", {
        bookingRoom: house.firstRoom(gone).id,
        room: house.rooms[0].id,
        guests: [house.person()],
        night: "tonight",
      })
    ).toMatchObject({ code: "INVALID", fields: [{ field: "night" }] });
  });

  it("is not a closed day's, and says why", () => {
    const house = smallHotel();
    afterMidnight(house);
    house.book([house.want(house.standard, 0, 1, { room: house.rooms[1].id })]);
    house.call("bookings.noShow", {
      booking: house.list("bookings.booking").rows[0]?.id,
      reason: "Gelmedi",
    });
    close(house, DAY);
    const booking = house.book([house.want(house.standard, 1, 1)]);
    expect(offers(house, booking)).toMatchObject({
      usual: "tonight",
      nights: [{ night: "tonight" }],
      whyNotPrevious: "22.12.2026 günü kapatıldı; o güne yazılmaz.",
    });
    expect(
      house.issue("stays.checkIn", {
        bookingRoom: house.firstRoom(booking).id,
        room: house.rooms[0].id,
        guests: [house.person()],
        night: "previous",
      }).message
    ).toBe("22.12.2026 günü kapatıldı; o güne yazılmaz.");
    // Nor is a night of it sold afterwards.
    expect(
      house.issue("bookings.create", {
        contactName: "Geç",
        channel: "phone",
        rooms: [house.want(house.standard, 0, 2)],
      })
    ).toMatchObject({ code: "PERIOD_LOCKED" });
    // By midday nobody looks for the night before any more: nothing is explained.
    midday(house, 1);
    expect(offers(house, booking).whyNotPrevious).toBeNull();
  });

  it("is asked in a house that closes no day until its guests leave", () => {
    const house = openHouse();
    house.call("core.businessType.apply", { businessType: "guesthouse" });
    const room = house.add("rooms.room", { code: "1", name: "Lavanta" });
    const type = {
      ...room,
      id: house.get("rooms.room", room.id)["room_type"] as string,
    };
    house.prices([{ roomTypeId: type.id, price: tl(1_000) }]);
    afterMidnight(house);
    const booking = house.book([house.want(type, 0, 2)]);
    expect(offers(house, booking)).toMatchObject({ usual: "previous" });
    expect(house.call("nightaudit.read")).toBeNull();
    midday(house, 1);
    expect(offers(house, booking)).toMatchObject({
      nights: [{ night: "tonight", arrivalOn: DAY }],
      whyNotPrevious: null,
    });
    expect(
      house.issue("stays.checkIn", {
        bookingRoom: house.firstRoom(booking).id,
        room: room.id,
        guests: [house.person()],
        night: "previous",
      }).message
    ).toContain("Önceki gece geçti");
  });

  it("tells what stands in the way of one of the nights", () => {
    const house = smallHotel();
    house.rooms.forEach((room) => {
      house.checkIn(
        house.book([house.want(house.standard, 0, 1, { room: room.id })]),
        room
      );
    });
    afterMidnight(house);
    const booking = house.book([house.want(house.standard, 1, 1)]);
    const { nights } = offers(house, booking);
    expect(nights[0]).toMatchObject({ night: "previous", total: null });
    expect(nights[0]?.["why"]).toContain("boş oda yok");
  });

  it("does not give a fault of the program as a reason", () => {
    const house = smallHotel();
    afterMidnight(house);
    const booking = house.book([house.want(house.standard, 1, 1)]);
    vi.spyOn(house.engine().services.pricing, "resolve").mockImplementation(
      () => {
        throw new Error("disk");
      }
    );
    expect(() => offers(house, booking)).toThrow("disk");
  });

  it("follows the rule by the hour", () => {
    const asked = { arrivalOn: on(1), departureOn: on(3), isWalkIn: true };
    const days = { today: on(1), previous: DAY };
    expect(nightChoices(asked, days)[0]).toEqual({
      night: "previous",
      arrivalOn: DAY,
      departureOn: on(2),
    });
    expect(nightChoices({ ...asked, arrivalOn: on(2) }, days)).toEqual([]);
    expect(usualNight([], "00:30")).toBeUndefined();
  });
});

describe("what was served", () => {
  it("goes on the day before at 00:30, with the hour it was written", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 3)]);
    house.checkIn(booking, house.rooms[0]);
    afterMidnight(house);
    expect(house.call("folio.serviceDays")).toEqual({
      today: on(1),
      previous: { on: DAY, isOpen: true, why: null },
    });
    const { line } = post(house, booking, { on: DAY });
    post(house, booking);
    const extras = linesOf(house, booking).filter(
      ({ about }) => about === "extra"
    );
    expect(extras).toMatchObject([
      { id: line, business_date: DAY },
      { business_date: on(1) },
    ]);
    expect(extras[0]?.["created_at"]).toMatch(/^2026-12-22T21:30/);
    for (const day of [on(-1), on(2)])
      expect(
        house.issue("folio.post", {
          booking: booking.id,
          description: "Minibar",
          unitPrice: 100,
          on: day,
        })
      ).toMatchObject({ code: "INVALID", fields: [{ field: "on" }] });
  });

  it("is not written on a closed day; its correction is today's", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 3)]);
    house.checkIn(booking, house.rooms[0]);
    const { line } = post(house, booking);
    const { line: moved } = post(house, booking, { description: "Çay" });
    afterMidnight(house);
    read(house);
    const { id } = close(house, DAY);
    const before = report(house, id);
    const refused = house.issue("folio.post", {
      booking: booking.id,
      description: "Minibar",
      unitPrice: 100,
      on: DAY,
    });
    expect(refused).toMatchObject({ code: "PERIOD_LOCKED" });
    expect(refused.message).toBe("22.12.2026 günü kapatıldı; o güne yazılmaz.");
    house.call("folio.correct", { line, reason: "Yanlış", amount: tl(100) });
    const to = house.call<{ id: string }>("folio.split", {
      folio: account(house, booking).id,
      lines: [moved],
      title: "Ayrı",
    }).id;
    const written = [
      ...linesOf(house, booking),
      ...house.call<{ lines: Row[] }>("folio.detail", { folio: to }).lines,
    ];
    expect(
      written
        .filter(({ business_date: day }) => day === DAY)
        .map(({ description }) => description)
        .sort()
    ).toEqual(
      expect.arrayContaining(["Minibar", "Çay"]) as unknown as string[]
    );
    expect(
      house.report("income", { period: { from: DAY, to: DAY } }).totals["extra"]
    ).toBe(tl(500));
    expect(
      house.report("income", { period: { from: on(1), to: on(1) } }).totals[
        "extra"
      ]
    ).toBe(tl(-150));
    // Printed again it is the one that was closed.
    expect(report(house, id)).toBe(before);
  });

  it("moves with its day while that is open", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 3)]);
    house.checkIn(booking, house.rooms[0]);
    const { line } = post(house, booking);
    afterMidnight(house);
    house.call("folio.split", {
      folio: account(house, booking).id,
      lines: [line],
      title: "Ayrı",
    });
    expect(
      house.report("income", { period: { from: DAY, to: DAY } }).totals["extra"]
    ).toBe(tl(250));
  });
});

describe("Günü kapat", () => {
  it("asks for who did not come, who did not leave, the nights and the till", () => {
    const house = smallHotel();
    const [room, other] = house.rooms;
    const missing = house.book([house.want(house.standard, 0, 2)]);
    const leaving = house.book([
      house.want(house.standard, -1, 1, {
        manual: { total: tl(3_000), reason: "Önceki liste" },
      }),
    ]);
    house.call("stays.checkIn", {
      bookingRoom: house.firstRoom(leaving).id,
      room: room.id,
      guests: [house.person()],
      night: "previous",
    });
    const staying = house.book([house.want(house.standard, 0, 3)]);
    house.checkIn(staying, other);
    house.call("billing.collect", {
      booking: staying.id,
      amount: tl(1_000),
      method: "cash",
    });
    afterMidnight(house);
    expect(
      house.today().items.filter(({ group }) => group === "close-day")
    ).toMatchObject([
      {
        title: "Günü kapat",
        text: "22.12.2026 günü kapatılmadı.",
        tone: "warning",
      },
    ]);
    expect(refusal(house, DAY).details["reason"]).toBe("arrivals");
    house.call("bookings.noShow", { booking: missing.id, reason: "Gelmedi" });
    expect(refusal(house, DAY).details["reason"]).toBe("departures");
    house.checkOut([house.firstRoom(leaving).stay as string]);
    expect(refusal(house, DAY).details["reason"]).toBe("nights");
    const state = read(house);
    expect(state).toMatchObject({
      day: DAY,
      waiting: 1,
      arrivals: [],
      departures: [],
      unposted: 0,
      openTill: DAY,
      pendingNotices: 2,
    });
    expect(refusal(house, DAY).details["reason"]).toBe("till");
    const { tills } = house.call<{
      tills: { summary: { session: { id: string }; expected: number } }[];
    }>("treasury.session.read");
    house.call("treasury.session.close", {
      counts: tills.map(({ summary }) => ({
        sessionId: summary.session.id,
        counted: tl(990),
        note: "Bozuk para eksik",
      })),
    });
    const keeper = house.add("staff.employee", {
      name: "Can Er",
      title: "Resepsiyon görevlisi",
    });
    expect(
      house.issue("nightaudit.close", { day: DAY, keeper: "yok" }).code
    ).toBe("NOT_FOUND");
    const { id, left } = close(house, DAY, { keeper: keeper.id });
    expect(left).toBe(0);
    expect(house.call("nightaudit.read")).toBeNull();
    expect(house.call("nightaudit.list", {})).toMatchObject({
      total: 1,
      rows: [{ day: DAY, closedBy: "Can Er", pendingNotices: 2 }],
    });
    const paper = report(house, id);
    expect(paper).toContain("Can Er");
    expect(paper).toContain("23.12.2026 00:30");
    // What was served and the money of the day stand under headings of their own.
    expect(paper.indexOf("Günün geliri")).toBeLessThan(
      paper.indexOf("Tahsilat ve kasa")
    );
    expect(paper).toContain("fark <strong>-10,00 TL</strong>");
    expect(
      house.call<{ fileName: object }>("outputs.render", {
        output: "audit-report",
        record: id,
      }).fileName
    ).toEqual({ of: null, document: "Yönetici raporu", detail: DAY });
    // Twice is once.
    expect(refusal(house, DAY).code).toBe("CONFLICT");
    expect(
      house.refusal("outputs.render", { output: "audit-report", record: "yok" })
    ).toBe("NOT_FOUND");
  });

  it("counts the till with the day: both are closed, or neither", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 3)]);
    house.checkIn(booking, house.rooms[0]);
    const late = house.book([house.want(house.standard, 0, 2)]);
    house.call("billing.collect", {
      booking: booking.id,
      amount: tl(1_000),
      method: "cash",
    });
    afterMidnight(house);
    read(house);
    const { tills } = house.call<{
      tills: { summary: { session: { id: string } } }[];
    }>("treasury.session.read");
    const counts = tills.map(({ summary }) => ({
      sessionId: summary.session.id,
      counted: tl(1_000),
    }));
    const closedTills = () =>
      house.call<{ total: number }>("treasury.session.list", { closed: true })
        .total;
    // Somebody never came: the count goes back with the day.
    expect(
      house.issue("nightaudit.close", { day: DAY, counts }).details["reason"]
    ).toBe("arrivals");
    expect(closedTills()).toBe(0);
    expect(read(house)).toMatchObject({ day: DAY, openTill: DAY });
    house.call("bookings.noShow", { booking: late.id, reason: "Gelmedi" });
    // A difference nobody explained keeps both open.
    expect(
      house.issue("nightaudit.close", {
        day: DAY,
        counts: counts.map((each) => ({ ...each, counted: tl(900) })),
      }).code
    ).toBeTruthy();
    expect(closedTills()).toBe(0);
    const { id } = close(house, DAY, { counts });
    expect(closedTills()).toBe(1);
    expect(report(house, id)).toContain("fark <strong>0,00 TL</strong>");
  });

  it.each(["nightaudit.close", "treasury.session.close"])(
    "asks before a till 1.000 TL or more away is closed: %s",
    (channel) => {
      const house = smallHotel();
      const booking = house.book([house.want(house.standard, 0, 3)]);
      house.checkIn(booking, house.rooms[0]);
      house.call("billing.collect", {
        booking: booking.id,
        amount: tl(1_250),
        method: "cash",
      });
      afterMidnight(house);
      read(house);
      const {
        tills: [till],
      } = house.call<{ tills: { summary: { session: { id: string } } }[] }>(
        "treasury.session.read"
      );
      const closing = (counted: number, more = {}) => ({
        day: DAY,
        counts: [
          {
            sessionId: till?.summary.session.id,
            counted: tl(counted),
            note: "Sayım",
          },
        ],
        ...more,
      });
      // A nought too many.
      expect(house.issue(channel, closing(12_500)).details).toMatchObject({
        accept: "large_difference",
      });
      expect(house.issue(channel, closing(250)).details).toMatchObject({
        accept: "large_difference",
      });
      house.call(channel, closing(250, { accept: ["large_difference"] }));
    }
  );

  it("closes two forgotten days one after the other", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 5)]);
    house.checkIn(booking, house.rooms[0]);
    afterMidnight(house);
    read(house);
    close(house, DAY);
    midday(house, 3);
    expect(
      house.today().items.filter(({ group }) => group === "close-day")
    ).toMatchObject([
      { text: "23.12.2026 gününden beri 2 gün kapatılmadı.", tone: "danger" },
    ]);
    expect(read(house)).toMatchObject({ day: on(1), waiting: 2 });
    // Not the later one first.
    expect(refusal(house, on(2)).code).toBe("CONFLICT");
    expect(close(house, on(1)).left).toBe(1);
    expect(close(house, on(2)).left).toBe(0);
    expect(refusal(house, on(3)).code).toBe("CONFLICT");
    expect(
      linesOf(house, booking)
        .filter(({ about }) => about === "room")
        .map(({ night_on: night }) => night)
    ).toEqual([DAY, on(1), on(2)]);
  });

  it("turns the month and the year with the night on its own side", () => {
    const house = smallHotel();
    house.setting("folio.lodgingTax", [
      { from: "2026-01-01", to: "2026-12-31", rate: 200 },
      { from: "2027-01-01", to: null, rate: 100 },
    ]);
    const booking = house.book([house.want(house.standard, 9, 2)]);
    house.clock.now = Date.parse("2027-01-01T00:30:00+03:00");
    enter(house, booking, house.rooms[0]);
    post(house, booking, { on: "2026-12-31" });
    house.clock.now += 24 * HOUR;
    read(house);
    const tax = linesOf(house, booking).filter(
      ({ about }) => about === "lodging_tax"
    );
    // The base is the night's price without its VAT, the rate that of the night.
    expect(tax.map(({ amount, business_date: day }) => [day, amount])).toEqual([
      ["2026-12-31", Math.round((tl(3_000) / 1.1) * 0.02)],
      ["2027-01-01", Math.round((tl(3_600) / 1.1) * 0.01)],
    ]);
    expect(
      house.report("income", {
        period: { from: "2026-12-01", to: "2026-12-31" },
      }).totals
    ).toMatchObject({ room: tl(3_000), extra: tl(250) });
    close(house, "2027-01-01");
    expect(
      house.call<{ rows: Values[] }>("nightaudit.list", {}).rows
    ).toMatchObject([{ day: "2027-01-01" }]);
    // Found by any part of the date as it is written.
    for (const [search, total] of [
      ["01.2027", 1],
      ["12.2026", 0],
    ] as const)
      expect(house.call("nightaudit.list", { search })).toMatchObject({
        total,
      });
  });

  it("holds against whoever writes: the file itself refuses a closed day", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 3)]);
    house.checkIn(booking, house.rooms[0]);
    afterMidnight(house);
    read(house);
    close(house, DAY);
    const { data, services } = house.engine();
    expect(() =>
      data.transaction(() =>
        services.treasury.recordMovement({
          accountId: services.treasury.accountFor({ method: "cash" }).id,
          kind: "income",
          amount: 100,
          date: DAY,
        } as never)
      )
    ).toThrow(/kapatıl|kilit/i);
  });

  it("lets money of a closed day be taken back today", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 3)]);
    house.checkIn(booking, house.rooms[0]);
    const paid = house.call<{ id: string }>("billing.collect", {
      booking: booking.id,
      amount: tl(1_000),
      method: "card",
    });
    afterMidnight(house);
    read(house);
    close(house, DAY);
    house.call("billing.collect.reverse", {
      movement: paid.id,
      reason: "Yanlış kart",
    });
    expect(account(house, booking)["paid"]).toBe(0);
    expect(
      house
        .read<{ date: string }>(
          "SELECT date FROM treasury_movement WHERE reversal_of = ?",
          paid.id
        )
        .map(({ date }) => date)
    ).toEqual([on(1)]);
  });

  it("asks nothing of a house that has had nobody", () => {
    const house = smallHotel();
    house.days(3);
    expect(
      house.today().items.filter(({ group }) => group === "close-day")
    ).toEqual([]);
  });

  it("lets the sample in and out of days that were closed", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 9)]);
    house.checkIn(booking, house.rooms[0]);
    afterMidnight(house);
    read(house);
    close(house, DAY);
    house.call("sample.load");
    expect(house.engine().days.closedThrough()).toBe(DAY);
    house.call("sample.clear");
    expect(house.engine().days.closedThrough()).toBe(DAY);
    expect(house.call("nightaudit.list", {})).toMatchObject({ total: 1 });
  });

  it("keeps the days a house closed though nothing was ever charged in it", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 1)]);
    afterMidnight(house);
    house.call("bookings.noShow", { booking: booking.id, reason: "Gelmedi" });
    close(house, DAY);
    house.call("sample.load");
    house.call("sample.clear");
    expect(house.engine().days.closedThrough()).toBe(DAY);
    expect(house.call("nightaudit.list", {})).toMatchObject({ total: 1 });
  });

  it("forgets the days closed over the sample alone", () => {
    const house = openHouse();
    house.call("sample.load");
    const { arrivals, day, departures } = house.call<{
      day: string;
      arrivals: Row[];
      departures: (Row & { booking: string })[];
    }>("nightaudit.read");
    for (const { id } of arrivals)
      house.call("bookings.cancelRoom", { bookingRoom: id, reason: "Gelmedi" });
    house.call("treasury.session.close", {
      counts: house
        .call<{
          tills: { summary: { session: Row; expected: number } }[];
        }>("treasury.session.read", {})
        .tills.map(({ summary }) => ({
          sessionId: summary.session.id,
          counted: summary.expected,
        })),
    });
    const { db } = house.engine().data;
    for (const { id } of departures)
      db.prepare(
        "UPDATE accommodation_booking_room SET departure_on = date(departure_on, '+3 day') WHERE id = ?"
      ).run(id);
    close(house, day);
    expect(house.engine().days.closedThrough()).toBe(day);
    house.call("sample.clear");
    expect(house.engine().days.closedThrough()).toBeNull();
    expect(house.call("nightaudit.list", {})).toMatchObject({ total: 0 });
  });
});
