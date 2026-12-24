import { describe, expect, it } from "vitest";

import { DAY, on, smallHotel, tckn, tl } from "../support/house";
import type { Row } from "../support/house";

describe("a stay", () => {
  it("opens only with every guest's identity (S08)", () => {
    const {
      book,
      checkIn,
      firstRoom,
      get,
      issue,
      list,
      person,
      rooms,
      standard,
      want,
    } = smallHotel();
    const booking = book([want(standard, 0, 2, { childAges: [5] })], {
      contactName: "Ayşe Yılmaz",
      phone: "0532 444 55 66",
    });
    const guests = [
      person("Ayşe Yılmaz"),
      person("Mert Yılmaz", { idNo: "" }),
      person("Can Yılmaz", { idNo: "", isWithParent: true }),
    ];
    const enter = (given: readonly unknown[]) => ({
      bookingRoom: firstRoom(booking).id,
      room: rooms[0].id,
      guests: given,
    });
    expect(issue("stays.checkIn", enter(guests))).toMatchObject({
      code: "BLOCKED",
      details: { reason: "guestIdentityMissing" },
      fields: [{ field: "guests.1.idNo" }],
    });
    expect(
      issue("stays.checkIn", enter([...guests, person("Fazla Biri")])).message
    ).toContain("3 kişilik");
    expect(list("stays.guest").total).toBe(0);
    checkIn(booking, rooms[0], [
      guests[0],
      { ...guests[1], idNo: tckn(77) },
      guests[2],
    ]);
    const kept = get("bookings.booking", booking.id);
    expect(kept["state"]).toBe("in_house");
    // Who booked has a card now, with what the register says.
    expect(get("party.account", kept["guest"] as string)).toMatchObject({
      name: "Ayşe Yılmaz",
      phone: "+905324445566",
      nationality: "TR",
      last_stay: DAY,
    });
    expect(list("stays.notice").rows.map((row) => row["id_no"])).toContain(
      "Veli ile"
    );
    expect(list("stays.notice", { filters: { open: true } }).total).toBe(3);
    expect(list("stays.guest", { filters: { "in-house": true } }).total).toBe(
      3
    );
    expect(list("stays.guest", { search: "mert" }).total).toBe(1);
    expect(list("stays.guest", { search: "101" }).total).toBe(3);
  });

  it("puts a guest's identity right word by word, and keeps it whole", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 2)]);
    house.checkIn(booking, house.rooms[0]);
    const { id: guest } = house.list("stays.guest").rows[0] as Row;
    const correct = (patch: object): unknown =>
      house.call("stays.guest.change", { guest, ...patch });
    correct({ idNo: tckn(77), lastName: "Yıldız" });
    expect(house.get("stays.guest", guest)).toMatchObject({
      id_no: tckn(77),
      name: "Ayşe Yıldız",
    });
    // What is told to the police is read from the same row.
    expect(house.list("stays.notice").rows).toMatchObject([
      { guest, id_no: tckn(77) },
    ]);
    expect(
      house.refusal("stays.guest.change", { guest, idKind: "passport" })
    ).toBe("BLOCKED");
    expect(house.refusal("stays.guest.change", { guest, idNo: "123" })).toBe(
      "BLOCKED"
    );
    expect(
      house.refusal("stays.guest.change", { guest: "yok", idNo: "123" })
    ).toBe("NOT_FOUND");
    correct({ nationality: "DE", idKind: "passport", idNo: "C01X00T47" });
    correct({ isWithParent: true });
    expect(house.call("stays.guest.identity", { guest })).toMatchObject({
      firstName: "Ayşe",
      nationality: "DE",
      idNo: "",
      isWithParent: true,
    });
  });

  it("knows a guest who comes again by their T.C. number", () => {
    const h = smallHotel();
    const first = h.person("Ayşe Yılmaz");
    const contactOf = (booking: Row): unknown[] =>
      h
        .engine()
        .data.db.prepare(
          `SELECT g.contact_id AS contact FROM accommodation_stay_guest g
             JOIN accommodation_stay s ON s.id = g.stay_id
           WHERE s.booking_room_id = ? ORDER BY g.is_primary DESC, g.created_at`
        )
        .all(h.firstRoom(booking).id)
        .map((row) => (row as Record<string, unknown>)["contact"]);
    const once = h.book([h.want(h.standard, 0, 1)]);
    h.checkIn(once, h.rooms[0], [first]);
    const [ayse] = contactOf(once);
    expect(ayse).toEqual(expect.any(String));
    // Again, on the phone and with nobody's card on the booking: the same card, not a second one.
    const again = h.book([h.want(h.standard, 0, 1)]);
    h.checkIn(again, h.rooms[1], [first, h.person("Mert Yılmaz")]);
    expect(contactOf(again)).toEqual([ayse, null]);
    expect(h.get("bookings.booking", again.id)["guest"]).toBe(
      h.get("bookings.booking", once.id)["guest"]
    );
    // A company's booking: its card is not the person's who sleeps there.
    const firm = h.add("party.account", {
      name: "Demir Ltd.",
      kind: "company",
      tax_number: "1234567890",
    });
    const theirs = h.book([h.want(h.standard, 0, 1)], { guest: firm.id });
    h.checkIn(theirs, h.rooms[2], [
      h.person("Can Kaya"),
      // Chosen by their card: a passport of another country says nothing of whose it is.
      h.person("Ayşe Yılmaz", {
        nationality: "DE",
        idKind: "passport",
        idNo: "U1234567",
        contact: ayse,
      }),
    ]);
    expect(contactOf(theirs)).toEqual([null, ayse]);
  });

  it("keeps one card for a guest a kapora was taken from first", () => {
    const h = smallHotel();
    const phone = "0532 111 22 33";
    const zeynep = h.person("Zeynep Demir");
    const booked = (more = {}) =>
      h.book([h.want(h.standard, 0, 1)], {
        contactName: "Zeynep Demir",
        phone,
        ...more,
      });
    const guestOf = (booking: Row) =>
      h.get("bookings.booking", booking.id)["guest"] as string;
    const [first, second, third] = [
      booked(),
      booked(),
      booked({ phone: "0533 444 55 66" }),
    ];
    h.call("billing.collect", {
      booking: first.id,
      amount: tl(100),
      method: "cash",
    });
    const card = guestOf(first);
    expect(h.get("party.account", card)["tax_number"]).toBeNull();
    // Known by the name and the number that called, before any identity was read.
    h.checkIn(second, h.rooms[1], [zeynep]);
    expect(guestOf(second)).toBe(card);
    expect(h.get("party.account", card)["tax_number"]).toBe(zeynep.idNo);
    // From another phone, by the number written at that check-in.
    h.checkIn(third, h.rooms[2], [zeynep]);
    expect(guestOf(third)).toBe(card);
  });

  it("moves to another room and ends, each told on its day", () => {
    const {
      big,
      book,
      call,
      checkIn,
      checkOut,
      days,
      detail,
      get,
      issue,
      list,
      person,
      rooms,
      standard,
      today,
      want,
    } = smallHotel();
    const booking = book([want(standard, 0, 3)]);
    const stay = checkIn(booking, rooms[0]);
    // Whoever joins later shows their identity too.
    expect(
      issue("stays.addGuest", {
        stay,
        guest: person("İkinci Kişi", { idNo: "123" }),
      })
    ).toMatchObject({
      code: "BLOCKED",
      details: { reason: "guestIdentityMissing" },
      fields: [{ field: "guest.idNo" }],
    });
    call("stays.addGuest", { stay, guest: person("İkinci Kişi") });
    expect(
      issue("stays.addGuest", { stay, guest: person("Üçüncü Kişi") }).message
    ).toContain("2 kişilik");
    days(1);
    const move = (room: { id: string }, more = {}) => ({
      stay,
      room: room.id,
      reason: "Klima bozuldu",
      ...more,
    });
    expect(issue("stays.moveRoom", move(rooms[0])).message).toContain(
      "zaten bu odada"
    );
    const next = call<{ stay: string }>("stays.moveRoom", move(big)).stay;
    expect(issue("stays.moveRoom", move(rooms[1])).code).toBe("WRONG_STATUS");
    // The nights stay at the price of the type that was sold.
    expect(get("bookings.booking", booking.id)["total"]).toBe(booking["total"]);
    expect(detail(booking).rooms[0]).toMatchObject({
      room: big.id,
      stay: next,
      guests: [
        { room: "101" },
        { room: "101" },
        { room: "201" },
        { room: "201" },
      ],
    });
    expect(today().figures).toMatchObject({
      inHouse: 1,
      departures: 0,
      notices: 4,
      freeTonight: 3,
    });
    days(2);
    expect(today().figures).toMatchObject({ departures: 1 });
    expect(
      issue("stays.moveRoom", {
        stay: next,
        room: rooms[0].id,
        reason: "Gürültü",
      }).message
    ).toContain("Çıkış günü gelmiş");
    checkOut([next]);
    expect(issue("stays.checkOut", { stays: [next] }).code).toBe(
      "WRONG_STATUS"
    );
    expect(issue("stays.checkOut", { stays: ["yok"] }).code).toBe("NOT_FOUND");
    expect(get("bookings.booking", booking.id)["state"]).toBe("checked_out");
    expect(
      list("stays.notice", { filters: { state: ["overdue"] } }).total
    ).toBe(4);
    const all = list("stays.notice").rows.map(({ id }) => id);
    expect(
      call("stays.notice.markManual", { notices: all, note: "Ali" })
    ).toEqual({
      marked: 6,
    });
    // Marked twice, a notice keeps its first day.
    days(1);
    call("stays.notice.markManual", { notices: all.slice(0, 1) });
    expect(get("stays.notice", all[0] as string)).toMatchObject({
      state: "manual_done",
      done_on: on(3),
      reference: "Ali",
    });
    expect(today().figures["notices"]).toBe(0);
    expect(issue("stays.notice.markManual", { notices: ["yok"] }).code).toBe(
      "NOT_FOUND"
    );
    for (const channel of ["stays.guest", "stays.notice"])
      expect(list(channel, { search: "ikinci" }).total).toBeGreaterThan(0);
  });

  it("starts on its day and changes only its end", () => {
    const {
      add,
      book,
      call,
      checkIn,
      days,
      firstRoom,
      issue,
      list,
      person,
      remove,
      rooms,
      standard,
      suite,
      today,
      want,
    } = smallHotel();
    const card = add("party.account", {
      name: "Selin Ak",
      phone: "0532 777 88 99",
      blacklisted: true,
    });
    const booking = book([want(standard, 1, 2)], { guest: card.id });
    const ask = () => ({
      bookingRoom: firstRoom(booking).id,
      room: rooms[0].id,
      guests: [person("Selin Ak")],
    });
    expect(issue("stays.checkIn", ask()).message).toContain(
      "Giriş günü gelmedi"
    );
    const open = () =>
      call<{
        rooms: { title: string }[];
        people: number;
        guest: { isBlacklisted: boolean } | null;
        last: { firstName: string } | null;
      }>("stays.checkIn.read", { bookingRoom: firstRoom(booking).id });
    expect(open()).toMatchObject({
      people: 2,
      guest: { isBlacklisted: true },
      last: null,
      rooms: [{ title: "101" }, { title: "102" }, { title: "103" }],
    });
    days(1);
    checkIn(booking, rooms[0], [person("Selin Ak")]);
    expect(open()).toMatchObject({ rooms: [], last: { firstName: "Selin" } });
    expect(issue("stays.checkIn", ask()).code).toBe("WRONG_STATUS");
    expect(
      issue("bookings.cancel", { booking: booking.id, reason: "Vazgeçti" })
        .message
    ).toContain("önce çıkışını");
    expect(remove("bookings.booking", booking)).toBe("CONFLICT");
    const changed = (more: object) => ({
      ...want(standard, 1, 2, { room: rooms[0].id }),
      bookingRoom: firstRoom(booking).id,
      version: firstRoom(booking).version,
      ...more,
    });
    expect(
      issue("bookings.changeRoom", changed({ roomType: suite.id })).code
    ).toBe("WRONG_STATUS");
    expect(issue("bookings.changeRoom", changed({ version: 99 })).code).toBe(
      "CONFLICT"
    );
    days(3);
    expect(today().items).toContainEqual(
      expect.objectContaining({
        group: "overstay",
        text: "Oda 101: çıkış günü geçti; çıkışını yapın ya da uzatın.",
      })
    );
    expect(issue("bookings.changeRoom", changed({})).fields[0]?.field).toBe(
      "departureOn"
    );
    call("bookings.changeRoom", changed({ departureOn: on(6) }));
    expect(firstRoom(booking).nightly).toHaveLength(5);
    // A booking whose days are over is not entered any more.
    const late = book([want(standard, 4, 1)]);
    days(2);
    expect(
      issue("stays.checkIn", {
        bookingRoom: firstRoom(late).id,
        room: rooms[1].id,
        guests: [person()],
      }).message
    ).toContain("Çıkış günü geçmiş");
    expect(
      call("stays.checkIn.read", { bookingRoom: firstRoom(late).id })
    ).toMatchObject({ rooms: [], guest: null, last: null });
    expect(
      list("bookings.room", { filters: { state: ["in_house"] } }).total
    ).toBe(1);
  });
});
