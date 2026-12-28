// A card given another name: whatever is still to come, in the house or open is called by the new
// one everywhere; what is over keeps the name it had, and so does a name typed by hand.
import type {
  Account,
  AccountId,
  Contact,
  ContactInput,
} from "@handijitcom/domain-party";
import { createPartyStore } from "@handijitcom/domain-party/sqlite";
import { foldTurkish } from "@handijitcom/tr";
import { describe, expect, it } from "vitest";

import { calledNow, followRenamedCards } from "../../lib/sqlite/names";
import { DAY, smallHotel, tl } from "../support/house";
import type { House, Row } from "../support/house";

const ACCOUNT = "party.account";
const OLD = "Nil Er";
const NEW = "Nil Deniz";

/** The hotel with one guest's booking at every stage, each on a room of its own. */
const everyStage = () => {
  const house = smallHotel();
  const { add, book, call, checkIn, rooms, standard, want } = house;
  const guest = add(ACCOUNT, { name: OLD, phone: "0532 100 00 01" });
  const of = { guest: guest.id, contactName: OLD };
  const pay = (booking: Row): unknown =>
    call("billing.collect", {
      booking: booking.id,
      amount: tl(100),
      method: "cash",
    });
  const gone = book([want(standard, 0, 1)], of);
  house.checkOut([checkIn(gone, rooms[0], [house.person(OLD)])]);
  const given = book([want(standard, 9, 1)], of);
  pay(given);
  call("bookings.cancel", { booking: given.id, reason: "Vazgeçti" });
  const inside = book([want(standard, 0, 2)], of);
  checkIn(inside, rooms[1], [house.person("Can Ak")]);
  const today_ = book([want(standard, 0, 1, { room: rooms[2].id })], of);
  const next = book([want(standard, 5, 2)], of);
  pay(next);
  const option = book([want(standard, 7, 1)], {
    ...of,
    optionUntil: `${DAY}T13:00`,
  });
  // A booking of the same card that says who comes.
  const typed = book([want(standard, 12, 1)], {
    ...of,
    contactName: "Can Ak",
  });
  pay(typed);
  call("messaging.task.add", {
    of: { booking: next.id },
    title: "Aranacak",
    dueDate: DAY,
  });
  return { ...house, gone, given, guest, inside, next, option, today_, typed };
};
/** Without what every write moves on. */
const unstamped = (said: unknown): unknown =>
  JSON.parse(
    JSON.stringify(said, (key, value: unknown) =>
      key === "version" || key === "updated_at" ? undefined : value
    )
  );
const called = (house: House, booking: Row): unknown =>
  house.get("bookings.booking", booking.id)["contact_name"];
const accountsOf = (house: House, booking: Row): Row[] =>
  house.call<Row[]>("folio.ofBooking", { booking: booking.id });
/** The card renamed as a version before this one did: nothing beside it follows. */
const renameCardOnly = (house: House, guest: Row, name: string): void => {
  const { contacts, accounts } = house.engine().services.party;
  const { contactId } = accounts.get(guest.id as AccountId) as Account;
  contacts.save({
    ...(contacts.get(contactId) as Contact),
    name,
  } as ContactInput);
};

describe("a guest's new name", () => {
  it("is what everything still to come, in the house or open is called by", () => {
    const house = everyStage();
    const { call, change, get, guest, list } = house;
    // The morning after: the first day waits to be closed.
    house.days(1);
    /** What the desk works with, by its channel. */
    const living = (): Record<string, unknown> => ({
      today: house.today(),
      board: call("housekeeping.board", {}),
      breakfast: call("stays.breakfast", {}),
      day: call("nightaudit.read"),
      calendar: call("rooms.calendar", { from: DAY, days: 31 }),
      upcoming: house.report("upcoming"),
      folios: list("folio.folio", { filters: { state: ["open"] } }),
      moveTo: call("folio.search", { text: "nil" }),
      bookings: list("bookings.booking", {
        filters: { state: ["confirmed", "option", "expired", "in_house"] },
      }),
      rooms: list("bookings.room", {
        filters: { state: ["active", "in_house"] },
      }),
      checkIn: call("stays.checkIn.read", {
        bookingRoom: house.firstRoom(house.today_).id,
      }),
      details: [house.inside, house.next, house.option].map((booking) =>
        house.detail(booking)
      ),
    });
    const before = living();
    // Every one of them does say the name.
    expect(
      Object.entries(before)
        .filter(([, said]) => !JSON.stringify(said).includes(OLD))
        .map(([name]) => name)
    ).toEqual([]);

    change(ACCOUNT, get(ACCOUNT, guest.id), { name: NEW });

    const after = living();
    for (const [name, said] of Object.entries(after)) {
      const text = JSON.stringify(said);
      expect([name, text.includes(OLD), text.includes(NEW)]).toEqual([
        name,
        false,
        true,
      ]);
    }
    // What is over is as it was, and so is who was typed by hand.
    for (const over of [house.gone, house.given])
      expect(called(house, over)).toBe(OLD);
    expect(accountsOf(house, house.gone)[0]?.["title"]).toBe(OLD);
    expect(called(house, house.typed)).toBe("Can Ak");
    expect(accountsOf(house, house.typed)[0]?.["title"]).toBe("Can Ak");
    // The search finds them by the new name, and one undo takes all of it back.
    expect(list("bookings.booking", { search: "deniz" }).total).toBe(4);
    house.engine().undo.undo();
    expect(unstamped(living())).toEqual(unstamped(before));
  });

  it("is what a stay and an account taken up again are called by", () => {
    const house = everyStage();
    const { call, change, get, gone, guest } = house;
    const [account] = accountsOf(house, gone) as [Row];
    change(ACCOUNT, get(ACCOUNT, guest.id), { name: NEW });
    call("stays.checkOut.reverse", { bookingRoom: house.firstRoom(gone).id });
    expect(called(house, gone)).toBe(NEW);
    expect(get("folio.folio", account.id)["title"]).toBe(NEW);
  });
});

describe("the money taken after a guest's new name", () => {
  it("is written to the new one: the payment, its receipt and the statement", () => {
    const house = everyStage();
    const { call, change, get, guest, list, next } = house;
    const paper = (output: string, record: string): string =>
      call<{ html: string }>("outputs.render", { output, record }).html;
    const paid = () => list("billing.payment", { limit: 100 }).rows;
    const [before] = paid().filter(({ party_name }) => party_name === OLD);
    const taken = paper("down-payment", (before as Row).id);
    expect(taken).toContain(OLD);
    const known = new Set(paid().map(({ id }) => id));
    change(ACCOUNT, get(ACCOUNT, guest.id), { name: NEW });

    // On a booking's account, and on the guest's own.
    for (const on of [{ booking: next.id }, { guest: guest.id }])
      call("billing.collect", {
        ...on,
        amount: tl(50),
        method: "cash",
        accept: ["over_debt"],
      });

    const added = paid().filter(({ id }) => !known.has(id));
    expect(added).toHaveLength(2);
    for (const { id, party_name } of added) {
      expect(party_name).toBe(NEW);
      const receipt = paper("payment", id);
      expect(receipt).toContain(NEW);
      expect(receipt).not.toContain(OLD);
    }
    expect(paper("account-statement", guest.id)).toContain(NEW);
    // A receipt given before is the one the guest has.
    expect(get("billing.payment", (before as Row).id)["party_name"]).toBe(OLD);
    expect(paper("down-payment", (before as Row).id)).toBe(taken);
  });
});

describe("a merge taken back after a rename", () => {
  it.each([
    ["the one that stays, before the merge", 0, true],
    ["the one that goes, before the merge", 1, true],
    ["the one that stays, while they were one", 0, false],
  ])("gives each guest their own name: %s", (_, at, isBefore) => {
    const house = smallHotel();
    const { add, book, call, list, standard, want } = house;
    const names = [OLD, "Ada Kaya"];
    const guests = names.map((name, index) =>
      add(ACCOUNT, { name, phone: `0532 100 00 0${String(index + 1)}` })
    ) as [Row, Row];
    const [keep, going] = guests;
    const bookings = guests.map(({ id }, index) =>
      book([want(standard, 3 + index * 3, 1)], {
        guest: id,
        contactName: names[index],
      })
    );
    const before = names[at] as string;
    const rename = (): void => {
      const { id } = guests[at] as Row;
      house.change(ACCOUNT, house.get(ACCOUNT, id), { name: NEW });
      names[at] = NEW;
    };
    if (isBefore) rename();
    call("party.duplicates.merge", {
      keep: keep.id,
      merge: going.id,
      version: house.get(ACCOUNT, going.id).version,
    });
    if (!isBefore) rename();
    const { id: merge } = call<{ id: string }>("party.duplicates.merged", {
      guest: keep.id,
    });
    call("party.duplicates.unmerge", { merge });

    const accountOf = house
      .engine()
      .data.db.prepare("SELECT name, search FROM party_account WHERE id = ?");
    guests.forEach(({ id }, index) => {
      const name = names[index] as string;
      const search = name.toLocaleLowerCase("tr");
      const account = accountOf.get(id) as { name: string; search: string };
      expect(account.name).toBe(name);
      expect(account.search).toContain(foldTurkish(name));
      expect(account.search).not.toContain(foldTurkish(before));
      expect(called(house, bookings[index] as Row)).toBe(name);
      expect(list(ACCOUNT, { search }).rows.map((row) => row.id)).toEqual([id]);
      expect(list("bookings.booking", { search }).total).toBe(1);
    });
    expect(list(ACCOUNT, { search: before }).total).toBe(0);
  });
});

const FIRST = {
  name: OLD,
  phone: "0532 100 00 01",
  email: "nil@ornek.com",
  address: "Çınar Sokak 1",
  city: "Bursa",
};
const SECOND = {
  name: "Ada Kaya",
  phone: "0533 200 00 02",
  email: "ada@ornek.com",
  address: "Defne Sokak 2",
  district: "Konak",
  city: "İzmir",
};
const WAITING = "bookings.booking";
const invoiceOf = (house: House, invoice: string) =>
  house.call<{
    document: {
      party: Record<string, string | null>;
      version: number;
    };
  }>("billing.invoice.detail", { invoice }).document;

/** The second guest left with a draft and an issued invoice, and comes again. */
const twoGuests = () => {
  const house = smallHotel();
  const { add, book, call, standard, want } = house;
  const [keep, going] = [FIRST, SECOND].map((card) => add(ACCOUNT, card)) as [
    Row,
    Row,
  ];
  const copied = {
    guest: going.id,
    contactName: SECOND.name,
    phone: SECOND.phone,
    email: SECOND.email,
  };
  const left = house.rooms
    .slice(0, 2)
    .map((room) => house.checkIn(book([want(standard, 0, 1)], copied), room));
  const own = book([want(standard, 3, 1)], {
    guest: keep.id,
    contactName: FIRST.name,
    phone: FIRST.phone,
  });
  const waiting = book([want(standard, 6, 1)], copied);
  const typed = book([want(standard, 9, 1)], {
    ...copied,
    contactName: "Can Ak",
    phone: "0534 300 00 03",
  });
  house.days(1);
  const [draft, issued] = left.map(
    (stay) =>
      (house.checkOut([stay], { withInvoice: true }).invoices[0] as Row).id
  ) as [string, string];
  call("billing.invoice.issue", {
    invoice: issued,
    version: invoiceOf(house, issued).version,
  });
  const said = () => ({
    bookings: [own, waiting, typed].map(({ id }) => {
      const { contact_name, email, guest, phone } = house.get(WAITING, id);
      return { contact_name, email, guest, phone };
    }),
    left: house
      .list("bookings.booking", {
        filters: { state: ["checked_out"] },
      })
      .rows.map(({ contact_name, phone }) => [contact_name, phone]),
    draft: invoiceOf(house, draft).party,
    issued: invoiceOf(house, issued).party,
  });
  const merge = (): void => {
    call("party.duplicates.merge", {
      keep: keep.id,
      merge: going.id,
      version: house.get(ACCOUNT, going.id).version,
    });
  };
  const unmerge = (): void => {
    const { id } = call<{ id: string }>("party.duplicates.merged", {
      guest: keep.id,
    });
    call("party.duplicates.unmerge", { merge: id });
  };
  return {
    ...house,
    draft,
    going,
    keep,
    merge,
    said,
    typed,
    unmerge,
    waiting,
  };
};

describe("what still lives with a card", () => {
  it("takes the card that stays after a merge, and its own again when that is taken back", () => {
    const house = twoGuests();
    const { going, keep, list, merge, said, unmerge, waiting } = house;
    const before = said();
    const phone = before.bookings[0]?.phone;
    merge();
    const after = said();
    expect(after.bookings).toEqual([
      before.bookings[0],
      { contact_name: OLD, email: FIRST.email, guest: keep.id, phone },
      { ...before.bookings[2], email: FIRST.email, guest: keep.id },
    ]);
    expect(after.draft).toMatchObject({
      name: OLD,
      address: FIRST.address,
      city: FIRST.city,
      email: FIRST.email,
    });
    expect(JSON.stringify(after.draft)).not.toMatch(/Ada|Defne|Konak|İzmir/u);
    // What is over and what was issued say what they said.
    expect([after.left, after.issued]).toEqual([before.left, before.issued]);

    // Another name while they were one is the first guest's alone.
    house.change(ACCOUNT, house.get(ACCOUNT, keep.id), { name: NEW });
    expect(said().bookings[1]?.contact_name).toBe(NEW);
    expect(said().draft["name"]).toBe(NEW);
    unmerge();
    const back = said();
    expect(back).toEqual({
      ...before,
      bookings: [
        { ...before.bookings[0], contact_name: NEW },
        ...before.bookings.slice(1),
      ],
    });
    expect(back.bookings[1]?.guest).toBe(going.id);
    const found = (channel: string, search: string) =>
      list(channel, { search }).rows.map(({ id }) => id);
    expect(found(WAITING, "nil")).toHaveLength(1);
    expect(found(WAITING, "ada")).toContain(waiting.id);
    expect(found("billing.invoice", "ada")).toHaveLength(2);
    expect(found("billing.invoice", "nil")).toEqual([]);
  });

  it("takes the card's new phone, address and name, and one undo takes them back", () => {
    const house = twoGuests();
    const before = house.said();
    house.change(ACCOUNT, house.get(ACCOUNT, house.going.id), {
      name: NEW,
      phone: "0535 400 00 04",
      city: "Van",
    });
    const after = house.said();
    expect(after.bookings[1]).toMatchObject({ contact_name: NEW });
    expect(String(after.bookings[1]?.phone)).toContain("400");
    expect(after.bookings[2]).toEqual(before.bookings[2]);
    expect(after.draft).toMatchObject({
      name: NEW,
      city: "Van",
      address: SECOND.address,
    });
    expect([after.left, after.issued]).toEqual([before.left, before.issued]);
    house.engine().undo.undo();
    expect(house.said()).toEqual(before);
  });

  it("is not written again for what it does not copy", () => {
    const house = twoGuests();
    const { version } = invoiceOf(house, house.draft);
    house.change(ACCOUNT, house.get(ACCOUNT, house.going.id), {
      pillow: "Yün",
    });
    expect(invoiceOf(house, house.draft).version).toBe(version);
  });

  it("keeps the phone a guest is reached by when the card that stays has none", () => {
    const house = twoGuests();
    const bare = house.add(ACCOUNT, { name: "Efe Er" });
    const { phone } = house.said().bookings[1] as { phone: unknown };
    house.call("party.duplicates.merge", {
      keep: bare.id,
      merge: house.going.id,
      version: house.get(ACCOUNT, house.going.id).version,
    });
    expect(house.said().bookings[1]).toMatchObject({
      contact_name: "Efe Er",
      phone,
    });
  });
});

describe("a file whose cards were renamed before", () => {
  it("has its living bookings and accounts called by the card, once it is proven", () => {
    const house = everyStage();
    const { engine, guest, next, typed } = house;
    renameCardOnly(house, guest, NEW);
    // The same words typed after the card gave them up are somebody else's.
    const later = house.book([house.want(house.standard, 14, 1)], {
      guest: guest.id,
      contactName: OLD,
    });
    expect(called(house, next)).toBe(OLD);

    followRenamedCards(engine().data.db);

    for (const lives of [house.inside, house.today_, next, house.option])
      expect(called(house, lives)).toBe(NEW);
    expect(accountsOf(house, next)[0]?.["title"]).toBe(NEW);
    for (const over of [house.gone, house.given, later])
      expect(called(house, over)).toBe(OLD);
    expect(accountsOf(house, house.gone)[0]?.["title"]).toBe(OLD);
    expect(called(house, typed)).toBe("Can Ak");
    expect(house.list("bookings.booking", { search: "deniz" }).total).toBe(4);
    expect(engine().data.journal.verify().ok).toBe(true);
  });

  it("has what still lives with a card that became another one say what that one says, once", () => {
    const house = twoGuests();
    const { going, keep, said } = house;
    const { data } = house.engine();
    const before = said();
    // As the versions before did: the card changes, then becomes the other one; nothing follows.
    const { contacts } = house.engine().services.party;
    const contactOf = ({ id }: Row): Contact["id"] =>
      (
        data.db
          .prepare("SELECT contact_id AS id FROM party_account WHERE id = ?")
          .get(id) as { id: Contact["id"] }
      ).id;
    const card = contacts.get(contactOf(going)) as Contact;
    const party = createPartyStore(data, {
      onAccountMerge: (from, to) => {
        for (const table of [
          "accommodation_booking",
          "accommodation_folio",
          "commercialdocument_document",
        ])
          for (const { id } of data.db
            .prepare(`SELECT id FROM ${table} WHERE account_id = ?`)
            .all(from) as { id: string }[]) {
            data.db
              .prepare(`UPDATE ${table} SET account_id = ? WHERE id = ?`)
              .run(to, id);
            data.journal.append({
              table,
              rowId: id,
              op: "update",
              version: null,
              changes: { account_id: [from, to] },
              reason: null,
            });
          }
      },
    });
    party.contacts.save({ ...card, city: "Van" } as ContactInput);
    party.contacts.merge({
      keepId: contactOf(keep),
      mergeId: card.id,
      mergeVersion: (party.contacts.get(card.id) as Contact).version,
    });
    // Written after the merge in the words of the card that went: by hand, it stays.
    const later = house.book([house.want(house.standard, 12, 1)], {
      guest: keep.id,
      contactName: "Ada Kaya",
    });
    expect(said().bookings[1]?.contact_name).toBe("Ada Kaya");

    followRenamedCards(data.db);

    const after = said();
    expect(after.bookings[1]).toMatchObject({
      contact_name: OLD,
      phone: before.bookings[0]?.phone,
      email: "nil@ornek.com",
    });
    expect(after.bookings[2]).toMatchObject({
      contact_name: "Can Ak",
      phone: before.bookings[2]?.phone,
    });
    expect(after.draft).toMatchObject({
      name: OLD,
      city: "Bursa",
      address: "Çınar Sokak 1",
    });
    expect(JSON.stringify(after.draft)).not.toMatch(/Ada|Defne|Konak|İzmir/u);
    expect([after.left, after.issued]).toEqual([before.left, before.issued]);
    expect(called(house, later)).toBe("Ada Kaya");
    expect(house.list("billing.invoice", { search: "nil" }).total).toBe(1);
    expect(data.journal.verify().ok).toBe(true);
    const seq = data.journal.lastSeq();
    followRenamedCards(data.db);
    expect(data.journal.lastSeq()).toBe(seq);
  });

  it("proposes the new name to a guest who comes again", () => {
    const house = everyStage();
    const known = house.call<{ last: Row | null }>("stays.checkIn.read", {
      bookingRoom: house.firstRoom(house.next).id,
    });
    expect(known.last).toMatchObject({ firstName: "Nil", lastName: "Er" });
    renameCardOnly(house, house.guest, NEW);
    const { last } = house.call<{ last: Row }>("stays.checkIn.read", {
      bookingRoom: house.firstRoom(house.next).id,
    });
    expect(last).toMatchObject({ nationality: "TR" });
    expect(last).not.toHaveProperty("firstName");
  });

  it("proves nothing of a row the journal knows nothing of", () => {
    const house = everyStage();
    const { data } = house.engine();
    renameCardOnly(house, house.guest, NEW);
    const called = (row: string) =>
      calledNow(data, house.guest.id, OLD, {
        table: "accommodation_booking",
        row,
      });
    expect(called(house.next.id)).toBe(NEW);
    expect(called("bilinmeyen")).toBeNull();
  });

  it("is left as it is when every name is the card's or was typed", () => {
    const house = everyStage();
    const { data } = house.engine();
    const seq = data.journal.lastSeq();
    followRenamedCards(data.db);
    expect(data.journal.lastSeq()).toBe(seq);
  });
});
