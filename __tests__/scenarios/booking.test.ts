import { describe, expect, it } from "vitest";

import { expectWhole } from "../support/cut";
import { DAY, on, smallHotel, tl } from "../support/house";
import type { Values } from "../support/house";

describe("a booking", () => {
  it("is priced night by night and stands in its lists", () => {
    const { book, detail, list, standard, suite, want } = smallHotel();
    // Tuesday to Sunday: Friday and Saturday have the weekend's price.
    const booking = book([want(standard, 0, 5), want(suite, 0, 2)], {
      contactName: "Deniz Kaya",
      phone: "0532 111 22 33",
    });
    expect(booking).toMatchObject({
      code: "RZ-000001",
      state: "confirmed",
      arrival_on: DAY,
      departure_on: on(5),
      nights: 5,
      room_count: 2,
      total: tl(3 * 3_000 + 2 * 3_600 + 2 * 6_000),
      is_room_missing: true,
      is_overbooked: false,
    });
    expect(detail(booking).rooms[0]?.nightly).toEqual([
      { on: on(0), amount: tl(3_000) },
      { on: on(1), amount: tl(3_000) },
      { on: on(2), amount: tl(3_000) },
      { on: on(3), amount: tl(3_600) },
      { on: on(4), amount: tl(3_600) },
    ]);
    expect(list("bookings.booking", { search: "deniz" }).total).toBe(1);
    expect(list("bookings.booking", { search: "rz-000001" }).total).toBe(1);
    expect(list("bookings.room", { search: "kaya" }).total).toBe(2);
  });

  it("prices one adult, a third one and the children by their age", () => {
    const { call, standard, suite, want } = smallHotel();
    const quote = (more: Values, kind = standard) =>
      call<{ total: number }>("pricing.quote", want(kind, 0, 2, more)).total;
    expect(quote({ adults: 1 })).toBe(tl(4_800));
    expect(quote({ adults: 3 })).toBe(tl(8_000));
    expect(quote({ childAges: [4] })).toBe(tl(6_000));
    expect(quote({ childAges: [4, 9] })).toBe(tl(7_000));
    expect(() => quote({ adults: 4 })).toThrow("en çok 3 yetişkin");
    // No price for an extra person: it says so and never lets them in for nothing.
    expect(() => quote({ adults: 3 }, suite)).toThrow();
    expect(() => call("pricing.quote", want(suite, 0, 1))).toThrow(
      "en az 2 gece"
    );
  });

  it("is refused where the type is full, and sold over it only with a reason", () => {
    const { book, issue, list, standard, today, want } = smallHotel();
    for (let index = 0; index < 3; index += 1) book([want(standard, 1, 3)]);
    expect(
      issue("bookings.create", {
        contactName: "Fazla",
        channel: "phone",
        rooms: [want(standard, 0, 2)],
      })
    ).toMatchObject({
      code: "BLOCKED",
      details: { reason: "soldOut", nights: [on(1)] },
    });
    book([want(standard, 0, 2, { overbookReason: "Bir oda iptal olacak" })]);
    expect(
      list("bookings.booking", { filters: { overbooked: true } }).total
    ).toBe(1);
    expect(today().items.map(({ group }) => group)).toContain("overbooked");
  });

  it("keeps the price told for a night when its days change", () => {
    const { book, call, firstRoom, prices, standard, want } = smallHotel();
    const booking = book([want(standard, 6, 2)]);
    prices([{ roomTypeId: standard.id, price: tl(5_000) }], on(1));
    const room = firstRoom(booking);
    const longer = {
      ...want(standard, 6, 3),
      bookingRoom: room.id,
      version: room.version,
    };
    expect(call("bookings.changeRoom.preview", longer)).toMatchObject({
      difference: tl(5_000),
    });
    call("bookings.changeRoom", longer);
    expect(firstRoom(booking).nightly.map(({ amount }) => amount)).toEqual([
      tl(3_000),
      tl(3_000),
      tl(5_000),
    ]);
  });

  it("becomes firm, changes its rooms and closes with them", () => {
    const {
      book,
      call,
      change,
      clock,
      detail,
      firstRoom,
      get,
      issue,
      list,
      remove,
      standard,
      today,
      want,
    } = smallHotel();
    const booking = book([want(standard, 0, 2)], {
      optionUntil: "2026-12-22T18:00",
    });
    expect(booking["state"]).toBe("option");
    clock.now += 7 * 3_600_000;
    expect(get("bookings.booking", booking.id)["state"]).toBe("expired");
    expect(
      list("bookings.booking", { filters: { state: ["expired"] } }).total
    ).toBe(1);
    expect(today().items).toContainEqual(
      expect.objectContaining({
        group: "expired",
        text: "Opsiyonu 22.12.2026 18:00'de doldu; kesinleştirin ya da iptal edin.",
      })
    );
    change("bookings.booking", booking, { option_until: "2026-12-23T12:00" });
    expect(get("bookings.booking", booking.id)["state"]).toBe("option");
    call("bookings.confirm", { booking: booking.id });
    expect(issue("bookings.confirm", { booking: booking.id }).code).toBe(
      "WRONG_STATUS"
    );
    // A firm booking has no end to change.
    change("bookings.booking", booking, {
      note: "Geç gelecek",
      option_until: "2027-01-01T12:00",
    });
    expect(get("bookings.booking", booking.id)).toMatchObject({
      note: "Geç gelecek",
      state: "confirmed",
      option_until: "2026-12-23T12:00",
    });
    expect(
      issue("bookings.booking:save", {
        id: booking.id,
        version: get("bookings.booking", booking.id).version,
        departure_on: on(9),
      }).fields[0]?.field
    ).toBe("departure_on");

    call("bookings.roomAdd", {
      booking: booking.id,
      room: want(standard, 1, 3),
    });
    expect(get("bookings.booking", booking.id)).toMatchObject({
      room_count: 2,
      departure_on: on(4),
    });
    call("bookings.cancelRoom", {
      bookingRoom: detail(booking).rooms[1]?.id,
      reason: "Arkadaşı gelmiyor",
    });
    expect(get("bookings.booking", booking.id)).toMatchObject({
      room_count: 1,
      departure_on: on(2),
      state: "confirmed",
    });
    call("bookings.cancel", { booking: booking.id, reason: "Yolda kaldı" });
    expect(get("bookings.booking", booking.id)).toMatchObject({
      state: "cancelled",
      cancel_reason: "Yolda kaldı",
      cancelled_on: DAY,
      room_count: 2,
    });
    for (const [channel, input] of [
      ["bookings.cancel", { booking: booking.id, reason: "Bir daha" }],
      ["bookings.roomAdd", { booking: booking.id, room: want(standard, 1, 3) }],
      [
        "bookings.assignRoom",
        { bookingRoom: firstRoom(booking).id, room: "x" },
      ],
      [
        "bookings.changeRoom",
        {
          ...want(standard, 1, 3),
          bookingRoom: firstRoom(booking).id,
          version: firstRoom(booking).version,
        },
      ],
    ] as const)
      expect(issue(channel, input).code).toBe("WRONG_STATUS");
    expect(remove("bookings.booking", booking)).toBeUndefined();
    expect(list("bookings.room").total).toBe(0);
  });

  it("is marked as not come only when its day is here", () => {
    const { book, call, get, issue, standard, today, want, days } =
      smallHotel();
    const booking = book([want(standard, 1, 2)]);
    expect(issue("bookings.noShow", { booking: booking.id }).message).toContain(
      "Giriş günü gelmeden"
    );
    days(2);
    expect(today().items).toContainEqual(
      expect.objectContaining({
        group: "late-arrival",
        text: "23.12.2026 günü gelecekti; giriş yapılmadı.",
      })
    );
    call("bookings.noShow", { booking: booking.id });
    expect(get("bookings.booking", booking.id)).toMatchObject({
      state: "no_show",
      cancel_reason: "Gelmedi",
    });
  });

  it("takes a price agreed on the phone, whole over its nights", () => {
    const { add, book, call, firstRoom, get, standard, want } = smallHotel();
    const booking = book([
      want(standard, 0, 3, {
        manual: { total: tl(1_000), reason: "Eski misafir" },
      }),
    ]);
    const room = firstRoom(booking);
    expect(room.nightly.map(({ amount }) => amount)).toEqual([
      33_333, 33_333, 33_334,
    ]);
    // The room chosen later changes nothing of it.
    call("bookings.changeRoom", {
      ...want(standard, 0, 2),
      bookingRoom: room.id,
      version: room.version,
    });
    expect(firstRoom(booking)).toMatchObject({
      total: 66_666,
      manualReason: "Eski misafir",
    });
    const short = add("bookings.booking", {
      contact_name: "Dosyadan Gelen",
      arrival_on: on(3),
      departure_on: on(5),
      room_type: standard.id,
      price: tl(4_000),
    });
    expect(get("bookings.booking", short.id)["total"]).toBe(tl(4_000));
  });

  it("says which of its rooms cannot be had, and what is wrong with an input", () => {
    const { issue, standard, suite, want, call } = smallHotel();
    const create = (...rooms: object[]) =>
      issue("bookings.create", { contactName: "Ali", channel: "phone", rooms });
    expect(
      create(want(standard, 0, 2), want(suite, 0, 2, { adults: 5 })).fields[0]
        ?.field
    ).toBe("rooms.1.adults");
    expect(create(want(standard, 2, 0)).fields[0]).toMatchObject({
      field: "rooms.0.departureOn",
      message: "Çıkış girişten sonra olmalı.",
    });
    expect(create(want(standard, 0, 400)).fields[0]?.message).toContain(
      "en çok 365 gece"
    );
    expect(create(want(standard, 0, 1, { room: "yok" })).code).toBe(
      "NOT_FOUND"
    );
    expect(
      issue("bookings.create", {
        contactName: "Ali",
        channel: "phone",
        phone: "12",
        rooms: [want(standard, 0, 1)],
      }).fields[0]?.message
    ).toBe("Telefon numarasını kontrol edin.");
    for (const channel of ["bookings.detail", "bookings.confirm"])
      expect(issue(channel, { booking: "yok" }).code).toBe("NOT_FOUND");
    expect(
      issue("bookings.assignRoom", { bookingRoom: "yok", room: "yok" }).code
    ).toBe("NOT_FOUND");
    expect(() => call("bookings.room:save", { contact_name: "x" })).toThrow();
  });
});

describe("a booking with its deposit", () => {
  it("is written with the money, or neither is", () => {
    const house = smallHotel();
    const booking = (amount: number) => ({
      contactName: "Nesrin Aksoy",
      channel: "phone",
      rooms: [house.want(house.standard, 0, 2)],
      deposit: { amount, method: "cash" },
    });
    const count = (channel: string): number => house.list(channel).total;
    const refused = house.issue(
      "bookings.createWithDeposit",
      booking(tl(300_000))
    );
    expect(refused.code).toBe("INVALID");
    expect(refused.fields).toMatchObject([{ field: "deposit.amount" }]);
    expect([count("bookings.booking"), count("billing.payment")]).toEqual([
      0, 0,
    ]);
    const { code, paper } = house.call<{
      code: string;
      paper: { output: string };
    }>("bookings.createWithDeposit", booking(tl(500)));
    // The number the refused one had is not lost.
    expect(code).toBe("RZ-000001");
    expect(paper.output).toBe("down-payment");
    expect([count("bookings.booking"), count("billing.payment")]).toEqual([
      1, 1,
    ]);
  });

  it("leaves nothing of either when it is cut off at the money", () => {
    const house = smallHotel();
    const written = expectWhole(house, "treasury_movement", () =>
      house.call("bookings.createWithDeposit", {
        contactName: "Nesrin Aksoy",
        channel: "phone",
        rooms: [house.want(house.standard, 0, 2)],
        deposit: { amount: tl(500), method: "cash" },
      })
    );
    expect(written).toEqual(
      expect.arrayContaining(["accommodation_booking", "treasury_movement"])
    );
  });
});
