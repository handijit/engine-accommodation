import { describe, expect, it } from "vitest";

import { on, openHouse, smallHotel, tl } from "../support/house";
import type { House, Row } from "../support/house";

type Account = Row & { readonly left: number; readonly state: string };
const accountOf = (house: House, booking: Row): Account =>
  house.call<Account[]>("folio.ofBooking", {
    booking: booking.id,
  })[0] as Account;
const linesOf = (house: House, folio: string) =>
  house.call<{
    previous: number;
    lines: (Row & { about: string; amount: number; isStanding: boolean })[];
  }>("folio.detail", { folio });
const balances = (house: House) =>
  house.call<{ cash: number; bank: number }>("dashboard.bar");
const stateOf = (house: House, booking: Row): unknown =>
  house.get("bookings.booking", booking.id)["state"];

describe("a room somebody has not left", () => {
  it("takes no second guest, and says who is in", () => {
    const house = smallHotel();
    const [first, second] = house.rooms;
    const seda = house.book([house.want(house.standard, 0, 1)]);
    const stay = house.checkIn(seda, first, [house.person("Seda Kurt")]);
    house.days(1);
    // The room is sold for tonight all the same: they leave today.
    const next = house.book([
      house.want(house.standard, 1, 2, { room: first.id }),
    ]);
    const { id: bookingRoom } = house.firstRoom(next);
    const read = house.call<{ occupants: Record<string, string> }>(
      "stays.checkIn.read",
      { bookingRoom }
    );
    expect(read.occupants).toEqual({ [first.id]: "Seda Kurt" });
    const guests = [house.person()];
    expect(
      house.issue("stays.checkIn", { bookingRoom, room: first.id, guests })
    ).toMatchObject({
      code: "CONFLICT",
      message: "101 odasında Seda Kurt var; önce çıkışını yapın.",
      fields: [{ field: "room" }],
    });
    // Nor does a guest who changes rooms.
    const other = house.book([house.want(house.standard, 1, 2)]);
    const moving = house.checkIn(other, second);
    expect(
      house.issue("stays.moveRoom", { stay: moving, room: first.id }).message
    ).toContain("Seda Kurt var");
    house.checkOut([stay]);
    house.checkIn(next, first, guests);
    expect(stateOf(house, next)).toBe("in_house");
  });

  it("warns when the same person is in another room too", () => {
    const house = smallHotel();
    const [first, second] = house.rooms;
    const same = house.person("Seda Kurt");
    const enter = (room: Row): readonly string[] => {
      const booking = house.book([house.want(house.standard, 0, 1)]);
      return house.call<{ elsewhere: string[] }>("stays.checkIn", {
        bookingRoom: house.firstRoom(booking).id,
        room: room.id,
        guests: [same],
      }).elsewhere;
    };
    expect(enter(first)).toEqual([]);
    expect(enter(second)).toEqual(["Seda Kurt, 101"]);
    const child = {
      ...same,
      idNo: "",
      isWithParent: true,
      birthOn: "2020-01-01",
    };
    const family = house.book([house.want(house.standard, 0, 1)]);
    expect(
      house.call("stays.checkIn", {
        bookingRoom: house.firstRoom(family).id,
        room: house.rooms[2].id,
        guests: [house.person(), child],
      })
    ).toMatchObject({ elsewhere: [] });
  });

  it("offers nobody's room to a guest who has to move", () => {
    const house = smallHotel();
    const [first, second, third] = house.rooms;
    const stay = house.checkIn(
      house.book([house.want(house.standard, 0, 3, { adults: 3 })]),
      first
    );
    house.checkIn(house.book([house.want(house.standard, 0, 1)]), second);
    const states = () =>
      house
        .call<{ state: string }[]>("stays.moveRoom.read", { stay })
        .map(({ state }) => state);
    house.call("housekeeping.setStatus", {
      rooms: [third.id],
      status: "dirty",
    });
    expect(states()).toEqual(["dirty", "clean"]);
    const free = house.call<{ id: string; isSmall: boolean }[]>(
      "stays.moveRoom.read",
      { stay }
    );
    // The booking's own type first; the second one is taken.
    expect(free.map(({ id }) => id)).toEqual([third.id, house.big.id]);
    expect(free.every(({ isSmall }) => !isSmall)).toBe(true);
    house.days(3);
    expect(house.call("stays.moveRoom.read", { stay })).toEqual([]);
  });

  it("calls no room dirty in a house that keeps no list of them", () => {
    const house = openHouse();
    house.call("core.businessType.apply", { businessType: "guesthouse" });
    const [lavender] = ["1", "2"].map((code) =>
      house.add("rooms.room", { code, name: `Oda ${code}` })
    ) as [Row];
    const type = {
      id: house.get("rooms.room", lavender.id)["room_type"] as string,
    } as Row;
    house.prices([{ roomTypeId: type.id, price: tl(1_000) }]);
    const stay = house.checkIn(house.book([house.want(type, 0, 2)]), lavender);
    expect(house.call("stays.moveRoom.read", { stay })).toMatchObject([
      { state: "clean" },
    ]);
  });
});

describe("a check-in pressed by mistake", () => {
  it("is taken back the same day, and the guest can come again", () => {
    const house = smallHotel();
    const [first, second] = house.rooms;
    const booking = house.book([house.want(house.standard, 0, 2)]);
    house.checkIn(booking, first);
    const { id: bookingRoom, ...room } = house.firstRoom(booking);
    expect(room).toMatchObject({ canUndoEntry: true });
    expect(house.call("stays.checkIn.reverse", { bookingRoom })).toEqual({
      wasTold: false,
    });
    expect(stateOf(house, booking)).toBe("confirmed");
    expect(house.list("stays.guest").rows).toEqual([]);
    expect(house.list("stays.notice").rows).toEqual([]);
    expect(house.refusal("stays.checkIn.reverse", { bookingRoom })).toBe(
      "WRONG_STATUS"
    );
    house.checkIn(booking, second);
    expect(house.firstRoom(booking).stay).not.toBeNull();
  });

  it("says when the police were told of it, and not once the guest moved", () => {
    const house = smallHotel();
    const [first, second] = house.rooms;
    const booking = house.book([house.want(house.standard, 0, 2)]);
    house.checkIn(booking, first);
    const told = house.list("stays.notice").rows.map(({ id }) => id);
    house.call("stays.notice.markManual", { notices: told });
    const { id: bookingRoom } = house.firstRoom(booking);
    expect(house.call("stays.checkIn.reverse", { bookingRoom })).toEqual({
      wasTold: true,
    });
    const stay = house.checkIn(booking, first);
    house.call("stays.moveRoom", { stay, room: second.id });
    expect(house.issue("stays.checkIn.reverse", { bookingRoom }).message).toBe(
      "Misafir başka odaya geçmiş; giriş geri alınmaz."
    );
  });

  it("takes the nights kept for a late guest off the account, and writes them again", () => {
    const house = smallHotel();
    const [first] = house.rooms;
    const booking = house.book([house.want(house.standard, 0, 3)]);
    house.days(1);
    const { id: bookingRoom } = house.firstRoom(booking);
    // The night kept for them is paid too.
    const enter = (): unknown =>
      house.call("stays.checkIn", {
        bookingRoom,
        room: first.id,
        guests: [house.person()],
        night: "previous",
      });
    enter();
    const { id, charged } = accountOf(house, booking) as Account & {
      charged: number;
    };
    expect(charged).toBeGreaterThan(0);
    house.call("stays.checkIn.reverse", { bookingRoom });
    expect(accountOf(house, booking)).toMatchObject({ charged: 0, left: 0 });
    enter();
    expect(accountOf(house, booking)).toMatchObject({ charged, left: charged });
    const nights = linesOf(house, id).lines.filter(
      ({ about, isStanding }) => about === "room" && isStanding
    );
    expect(nights).toHaveLength(1);
    // Once that night's day is closed, its report counts the guest.
    expect(house.firstRoom(booking)).toMatchObject({ canUndoEntry: true });
    house.call("nightaudit.close", { day: on(0), counts: [] });
    expect(house.firstRoom(booking)).toMatchObject({ canUndoEntry: false });
    expect(house.issue("stays.checkIn.reverse", { bookingRoom }).message).toBe(
      "Misafirin ilk gecesi kapatılmış; giriş geri alınmaz, çıkış yapın."
    );
    // A later check-in is not today's.
    house.days(1);
    expect(house.refusal("stays.checkIn.reverse", { bookingRoom })).toBe(
      "WRONG_STATUS"
    );
  });
});

describe("a late guest's check-in taken back", () => {
  it("leaves the booking its own days and price, unless they were changed since", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 3)]);
    const { id: bookingRoom, ...before } = house.firstRoom(booking);
    const days = {
      arrival_on: before["arrival_on"],
      departure_on: before["departure_on"],
      total: before.total,
    };
    house.days(1);
    house.checkIn(booking, house.rooms[0]);
    expect(house.firstRoom(booking)).toMatchObject({ arrival_on: on(1) });
    house.call("stays.checkIn.reverse", { bookingRoom });
    expect(house.firstRoom(booking)).toMatchObject(days);
    house.checkIn(booking, house.rooms[0]);
    const room = house.firstRoom(booking);
    house.call("bookings.changeRoom", {
      bookingRoom,
      version: room.version,
      arrivalOn: on(1),
      departureOn: on(4),
      adults: 2,
      roomType: house.standard.id,
      room: room.room,
      board: "BB",
    });
    house.call("stays.checkIn.reverse", { bookingRoom });
    expect(house.firstRoom(booking)).toMatchObject({
      arrival_on: on(1),
      departure_on: on(4),
    });
  });
});

describe("a booking given up by mistake", () => {
  const deposit = (house: House, booking: Row, method = "cash"): void => {
    house.call("billing.collect", {
      booking: booking.id,
      amount: tl(1_000),
      method,
    });
  };

  it("asks no reason, and comes back with its room", () => {
    const house = smallHotel();
    const booking = house.book([
      house.want(house.standard, 0, 2, { room: house.rooms[0].id }),
    ]);
    house.call("bookings.noShow", { booking: booking.id });
    expect(stateOf(house, booking)).toBe("no_show");
    expect(house.call("bookings.reopen", { booking: booking.id })).toEqual({
      withoutRoom: 0,
    });
    expect(stateOf(house, booking)).toBe("confirmed");
    expect(house.firstRoom(booking).room).toBe(house.rooms[0].id);
    house.call("bookings.cancel", { booking: booking.id });
    expect(house.get("bookings.booking", booking.id)).toMatchObject({
      state: "cancelled",
      cancel_reason: "Belirtilmedi",
    });
    house.call("bookings.reopen", { booking: booking.id });
    expect(house.refusal("bookings.reopen", { booking: booking.id })).toBe(
      "WRONG_STATUS"
    );
  });

  it("is an option again when it was one", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 1, 2)], {
      optionUntil: `${on(1)}T18:00`,
    });
    house.call("bookings.cancel", { booking: booking.id });
    house.call("bookings.reopen", { booking: booking.id });
    expect(stateOf(house, booking)).toBe("option");
  });

  it("brings back only the rooms that ended with it; one given up alone comes by itself", () => {
    const house = smallHotel();
    const booking = house.book([
      house.want(house.standard, 0, 2),
      house.want(house.standard, 0, 2),
      house.want(house.standard, 0, 2),
    ]);
    const alone = house.firstRoom(booking);
    house.call("bookings.cancelRoom", { bookingRoom: alone.id });
    house.call("bookings.cancel", { booking: booking.id });
    house.call("bookings.reopen", { booking: booking.id });
    const states = (): string[] =>
      house.detail(booking).rooms.map(({ state }) => state);
    expect(states().sort()).toEqual(["active", "active", "cancelled"]);
    house.call("bookings.reopen", {
      booking: booking.id,
      bookingRoom: alone.id,
    });
    expect(states()).toEqual(["active", "active", "active"]);
  });

  it("comes back whole where the history says nothing of its end", () => {
    const house = smallHotel();
    const forget = (): void => {
      house.engine().data.db.exec("DELETE FROM data_journal");
    };
    const booking = house.book([
      house.want(house.standard, 0, 2),
      house.want(house.standard, 0, 2),
    ]);
    house.call("bookings.cancel", { booking: booking.id });
    forget();
    house.call("bookings.reopen", { booking: booking.id });
    expect(house.detail(booking).rooms.map(({ state }) => state)).toEqual([
      "active",
      "active",
    ]);
    house.checkIn(booking, house.rooms[0]);
    forget();
    house.call("stays.checkIn.reverse", {
      bookingRoom: house.firstRoom(booking).id,
    });
    expect(house.firstRoom(booking)).toMatchObject({
      arrival_on: on(0),
      departure_on: on(2),
    });
  });

  it("waits for another room when its own was given, and stays closed when none is left", () => {
    const house = smallHotel();
    const [first, second, third] = house.rooms;
    const booking = house.book([
      house.want(house.standard, 0, 2, { room: first.id }),
    ]);
    house.call("bookings.cancel", { booking: booking.id });
    house.book([house.want(house.standard, 0, 2, { room: first.id })]);
    expect(house.call("bookings.reopen", { booking: booking.id })).toEqual({
      withoutRoom: 1,
    });
    expect(house.firstRoom(booking).room).toBeNull();
    house.call("bookings.cancel", { booking: booking.id });
    for (const { id } of [second, third])
      house.book([house.want(house.standard, 0, 2, { room: id })]);
    expect(
      house.issue("bookings.reopen", { booking: booking.id }).message
    ).toContain("boş oda kalmadı");
    house.days(2);
    expect(
      house.issue("bookings.reopen", { booking: booking.id }).message
    ).toContain("Çıkış günü geçmiş");
  });

  it("gives the money back from where it came, and takes the fee off when it comes again", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 2)]);
    deposit(house, booking);
    deposit(house, booking, "wire_transfer");
    expect(balances(house)).toMatchObject({ cash: tl(1_000), bank: tl(1_000) });
    const { papers } = house.call<{ papers: Row[] }>("bookings.cancelWithFee", {
      booking: booking.id,
      fee: tl(500),
      isGivenBack: true,
    });
    // 1,500 goes back: all the bank took last, the rest from the till.
    expect(papers).toHaveLength(2);
    expect(balances(house)).toMatchObject({ cash: tl(500), bank: 0 });
    expect(accountOf(house, booking).left).toBe(0);
    house.call("bookings.reopen", { booking: booking.id });
    expect(accountOf(house, booking).left).toBe(-tl(500));
  });

  it("gives back at the bank what a card paid, and keeps it when it stays", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 2)]);
    house.call("treasury.session.read");
    deposit(house, booking);
    deposit(house, booking, "card");
    house.call("bookings.cancelWithFee", { booking: booking.id, fee: 0 });
    expect(accountOf(house, booking).left).toBe(-tl(2_000));
    expect(balances(house).cash).toBe(tl(1_000));
  });

  it("gives back no more than is over, a card's part from the bank", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 2)]);
    house.call("treasury.session.read");
    deposit(house, booking);
    deposit(house, booking, "card");
    const { papers } = house.call<{ papers: Row[] }>("bookings.cancelWithFee", {
      booking: booking.id,
      fee: tl(1_000),
      isGivenBack: true,
    });
    // The card's 1,000 is all there is to give; the till's stays for the fee.
    expect(papers).toHaveLength(1);
    expect(balances(house).cash).toBe(tl(1_000));
    expect(accountOf(house, booking).left).toBe(0);
  });

  it("leaves an account of it that is settled as it is", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 2)]);
    const { folio, line } = house.call<{ folio: string; line: string }>(
      "folio.post",
      { booking: booking.id, description: "Su", unitPrice: tl(10) * 100 }
    );
    const { id: other } = house.call<Row>("folio.split", {
      folio,
      lines: [line],
      title: "Eşi",
    });
    house.call("billing.collect", {
      folio: other,
      amount: tl(10),
      method: "cash",
    });
    house.call("folio.close", { folio: other });
    const { papers } = house.call<{ papers: Row[] }>("bookings.cancelWithFee", {
      booking: booking.id,
      fee: 0,
      isGivenBack: true,
    });
    expect(papers).toEqual([]);
    expect(balances(house).cash).toBe(tl(10));
  });

  it("opens an account closed over its fee again", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 2)]);
    house.call("bookings.cancelWithFee", { booking: booking.id, fee: tl(500) });
    const { id } = accountOf(house, booking);
    house.call("billing.collect", {
      folio: id,
      amount: tl(500),
      method: "cash",
    });
    house.call("folio.close", { folio: id });
    house.call("bookings.reopen", { booking: booking.id });
    expect(accountOf(house, booking)).toMatchObject({
      state: "open",
      left: -tl(500),
    });
  });
});

describe("a guest who leaves", () => {
  it("before their day is shown with the nights they stayed", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 3)]);
    const stay = house.checkIn(booking, house.rooms[0]);
    house.checkOut([stay]);
    expect(house.get("bookings.booking", booking.id)).toMatchObject({
      departure_on: on(1),
      nights: 1,
      total: tl(3_000),
    });
    expect(house.firstRoom(booking)).toMatchObject({
      departure_on: on(1),
      nights: 1,
      total: tl(3_000),
      nightly: [{ on: on(0), amount: tl(3_000) }],
    });
    // Taken back, the nights agreed are there again.
    house.call("stays.checkOut.reverse", {
      bookingRoom: house.firstRoom(booking).id,
    });
    expect(house.firstRoom(booking)).toMatchObject({
      departure_on: on(3),
      nights: 3,
    });
  });

  it("pays in parts, and what is left is their debt until it is paid", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 1)]);
    const stay = house.checkIn(booking, house.rooms[0]);
    const { accounts } = house.call<{ accounts: { left: number }[] }>(
      "stays.checkOut.preview",
      { stays: [stay] }
    );
    const owed = (accounts[0] as { left: number }).left;
    const pay = (methods: readonly string[]) =>
      methods.map((method) => ({ folio: null, amount: tl(1_000), method }));
    expect(
      house.issue("stays.checkOut", { stays: [stay], payments: pay(["cash"]) })
        .message
    ).toContain("tahsil edin ya da borç yazın");
    house.call("stays.checkOut", {
      stays: [stay],
      payments: pay(["cash", "card"]),
      asDebt: true,
      withInvoice: true,
    });
    const account = accountOf(house, booking);
    expect(account).toMatchObject({
      is_closed: true,
      state: "waiting",
      left: owed - tl(2_000),
    });
    const { id: paper } = house.call<Row>("billing.collect", {
      folio: account.id,
      amount: tl(500),
      method: "cash",
    });
    expect(accountOf(house, booking).left).toBe(owed - tl(2_500));
    house.call("billing.collect.reverse", { movement: paper });
    expect(accountOf(house, booking).left).toBe(owed - tl(2_000));
    // From their own page too.
    house.call("billing.collect", {
      guest: account["guest"],
      amount: owed - tl(2_000),
      method: "cash",
    });
    expect(accountOf(house, booking)).toMatchObject({ left: 0, state: "paid" });
  });

  it("closes an account with a debt only when it is said to be one", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 1)]);
    house.call("bookings.cancelWithFee", { booking: booking.id, fee: tl(500) });
    const { id: folio } = accountOf(house, booking);
    expect(house.refusal("folio.close", { folio })).toBe("BLOCKED");
    house.call("folio.close", { folio, asDebt: true });
    expect(accountOf(house, booking)).toMatchObject({
      left: tl(500),
      state: "waiting",
      due_on: null,
    });
  });
});

describe("money", () => {
  it("paid too much on one account is not taken off what is owed on another", () => {
    const house = smallHotel();
    const guest = house.add("party.account", {
      name: "Mehmet Kaya",
      kind: "guest",
    });
    const book = (from: number) =>
      house.book([house.want(house.standard, from, 1)], { guest: guest.id });
    const [owing, over] = [book(0), book(5)];
    house.call("bookings.cancelWithFee", { booking: owing.id, fee: tl(800) });
    house.call("billing.collect", {
      booking: over.id,
      amount: tl(1_500),
      method: "cash",
    });
    house.call("bookings.cancel", { booking: over.id });
    expect(linesOf(house, accountOf(house, over).id).previous).toBe(tl(800));
  });

  it("of an extra is its card's price when none is said", () => {
    const house = smallHotel();
    const towel = house.add("pricing.extra", {
      name: "Havlu",
      sale_price: 180 * 10_000,
    });
    const booking = house.book([house.want(house.standard, 0, 1)]);
    house.call("folio.post", { booking: booking.id, product: towel.id });
    expect(accountOf(house, booking).left).toBe(tl(180));
  });

  it("of the book goes on the day of its receipt, never on one to come", () => {
    const house = smallHotel();
    const spend = (more: object) => ({
      kind: "expense",
      category: "Market",
      amount: tl(100),
      method: "wire_transfer",
      ...more,
    });
    expect(
      house.issue("billing.book.add", spend({ date: on(1) })).fields
    ).toEqual([{ field: "date", message: "İleri tarihli kayıt yazılmaz." }]);
    house.call("billing.book.add", {
      ...spend({ date: on(-1) }),
      kind: "income",
    });
    expect(house.list("billing.payment").rows).toMatchObject([
      { date: on(-1), amount: tl(100) },
    ]);
  });

  it("of an invoice given back wrongly is asked for again once the return is cancelled", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 1)]);
    const { idNo, ...guest } = house.person("Ayşe Yılmaz");
    const stay = house.checkIn(booking, house.rooms[0], [{ ...guest, idNo }]);
    const [draft] = house.checkOut([stay], { withInvoice: true }).invoices as [
      Row,
    ];
    const issue = ({ id, version }: Row): void => {
      house.call("billing.invoice.issue", { invoice: id, version });
    };
    issue(draft);
    // The number given at the check-in is the invoice's too, and on its paper.
    expect(
      house.call<{ html: string }>("outputs.render", {
        output: "invoice",
        record: draft.id,
      }).html
    ).toContain(String(idNo));
    expect(
      house.call("billing.invoice.detail", { invoice: draft.id })
    ).toMatchObject({ document: { party: { taxNumber: idNo } } });
    const giveBack = (): Row =>
      house.call<Row>("billing.invoice.return", { invoice: draft.id });
    const back = giveBack();
    expect(house.refusal("billing.invoice.cancel", { invoice: back.id })).toBe(
      "WRONG_STATUS"
    );
    issue(back);
    expect(
      house.issue("billing.invoice.return", { invoice: draft.id }).message
    ).toContain("tamamı iade edilmiş: SFT");
    expect(
      house.refusal("billing.invoice.return", {
        invoice: draft.id,
        lines: [{ line: "yok", quantity: 1 }],
      })
    ).not.toBe("CONFLICT");
    house.call("billing.invoice.cancel", { invoice: back.id });
    issue(giveBack());
  });
});

describe("a question instead of a refusal", () => {
  it("takes more than is left once it is said yes to: the guest's credit", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 1)]);
    house.checkIn(booking, house.rooms[0]);
    house.call("folio.open", { booking: booking.id });
    const { id: folio, guest } = accountOf(house, booking);
    const owed = Number(
      house.issue("billing.collect", {
        folio,
        amount: tl(100_000),
        method: "card",
      }).details["debt"]
    );
    expect(owed).toBeGreaterThan(0);
    const take = { folio, amount: owed + tl(500), method: "card" };
    const asked = house.issue("billing.collect", take);
    expect(asked.message).toContain(
      "500,00 TL fazlası misafirin alacağı olur. Yine de alınsın mı?"
    );
    expect(asked.details).toMatchObject({ accept: "over_debt", over: tl(500) });
    house.call("billing.collect", { ...take, accept: ["over_debt"] });
    expect(
      house.issue("billing.collect", { folio, amount: 1, method: "card" })
        .message
    ).toContain("Alınacak borç yok");
    // From the card's page the same is asked of all they owe.
    expect(
      house.issue("billing.collect", { guest, amount: tl(1), method: "card" })
        .details
    ).toMatchObject({ accept: "over_debt" });
  });

  it("writes an expense the till does not hold once it is said yes to", () => {
    const house = smallHotel();
    const { cash } = balances(house);
    const spend = {
      kind: "expense",
      category: "Personel",
      amount: cash + tl(50),
      method: "cash",
    };
    expect(house.issue("billing.book.add", spend).details).toMatchObject({
      accept: "insufficient_balance",
    });
    expect(balances(house).cash).toBe(cash);
    house.call("billing.book.add", {
      ...spend,
      accept: ["insufficient_balance"],
    });
    expect(balances(house).cash).toBe(-tl(50));
  });

  it("gives money back from a till that holds less once it is said yes to", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 3, 1)]);
    house.call("billing.collect", {
      booking: booking.id,
      amount: tl(1_000),
      method: "cash",
    });
    house.call("billing.book.add", {
      kind: "expense",
      category: "Personel",
      amount: balances(house).cash,
      method: "cash",
    });
    const cancel = {
      booking: booking.id,
      reason: "",
      fee: 0,
      isGivenBack: true,
    };
    const asked = house.issue("bookings.cancelWithFee", cancel);
    expect(asked).toMatchObject({
      details: { accept: "insufficient_balance" },
    });
    expect(stateOf(house, booking)).not.toBe("cancelled");
    house.call("bookings.cancelWithFee", {
      ...cancel,
      accept: ["insufficient_balance"],
    });
    expect(stateOf(house, booking)).toBe("cancelled");
    expect(balances(house).cash).toBe(-tl(1_000));
  });
});

it("an invoice given back asks for nothing, and says it was given back", () => {
  const house = smallHotel();
  const booking = house.book([house.want(house.standard, 0, 2)]);
  const stay = house.checkIn(booking, house.rooms[0]);
  house.days(2);
  const [draft] = house.checkOut([stay], {
    withInvoice: true,
    asDebt: true,
    payments: [],
  }).invoices as [Row];
  const issue = ({ id, version }: Row): void => {
    house.call("billing.invoice.issue", { invoice: id, version });
  };
  issue(draft);
  const row = (): Row =>
    house.list("billing.invoice", { filters: { type: ["sales_invoice"] } })
      .rows[0] as Row;
  const whole = Number(row()["open_amount"]);
  expect(whole).toBe(row()["payable"]);
  const [line] = house.call<{ document: { lines: Row[] } }>(
    "billing.invoice.detail",
    { invoice: draft.id }
  ).document.lines as [Row];
  issue(
    house.call<Row>("billing.invoice.return", {
      invoice: draft.id,
      lines: [{ line: line.id, quantity: 10_000 }],
    })
  );
  expect(row()["return_state"]).toBe("partial");
  expect(row()["open_amount"]).toBeLessThan(whole);
  expect(row()["open_amount"]).toBeGreaterThan(0);
  const rest = house.call<Row>("billing.invoice.return", { invoice: draft.id });
  issue(rest);
  expect(row()).toMatchObject({ return_state: "full", open_amount: 0 });
  house.call("billing.invoice.cancel", { invoice: rest.id });
  expect(row()["return_state"]).toBe("partial");
});
