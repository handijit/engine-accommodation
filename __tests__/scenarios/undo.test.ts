// Every "Geri al" a screen offers works: each act that has one is done here with real rows and
// taken back, and what it changed is as it was. What cannot be taken back is not offered: the
// screens read `undo` of a payment, `canReturn` of a room and `canReopen` of an account. The last
// test reads the screens' own source, so a new "Geri al" joins this list.
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { DAY, on, smallHotel, tl } from "../support/house";
import type { Row, Values } from "../support/house";

type Folio = Row & { charged: number; left: number; state: string };
type Line = {
  id: string;
  about: string;
  amount: number;
  isStanding: boolean;
};
type Undo = {
  /** What the screen calls when "Geri al" is pressed. */
  readonly channel: string;
  /** Does the act, and answers how it is read and how it is taken back. */
  readonly open: () => {
    readonly read: () => unknown;
    readonly run: () => void;
    readonly back: () => void;
  };
};

/** A guest who is in for two nights. */
const inHouse = () => {
  const house = smallHotel();
  const booking = house.book([house.want(house.standard, 0, 2)]);
  const stay = house.checkIn(booking, house.rooms[0]);
  house.call("folio.open", { booking: booking.id });
  const room = house.firstRoom(booking).id;
  const folio = (): Folio =>
    house.call<Folio[]>("folio.ofBooking", { booking: booking.id })[0] as Folio;
  const account = () =>
    house.call<{ canReopen: boolean; lines: Line[]; invoices: Row[] }>(
      "folio.detail",
      { folio: folio().id }
    );
  const standing = (): Line[] =>
    account().lines.filter(({ isStanding }) => isStanding);
  const post = (): void => {
    house.call("folio.post", {
      folio: folio().id,
      ...EXTRA,
    });
  };
  const canReturn = (): boolean =>
    (house.firstRoom(booking) as unknown as { canReturn: boolean }).canReturn;
  const reverseOut = { bookingRoom: room };
  return {
    ...house,
    account,
    booking,
    canReturn,
    folio,
    post,
    reverseOut,
    room,
    standing,
    stay,
  };
};
type Guest = ReturnType<typeof inHouse>;
const EXTRA: Values = {
  description: "Kuru temizleme",
  unitPrice: 2_500_000,
};

/** Takes back money as its dialog does: only while the dialog has the button. */
const reversePayment = (house: Guest, movement: string): void => {
  const shown = () =>
    house.call<{ undo: unknown; isTakenBack: boolean }>(
      "billing.payment.detail",
      { movement }
    );
  expect(shown().undo).not.toBeNull();
  house.call("billing.collect.reverse", { movement, reason: "Yanlış" });
  expect(shown()).toMatchObject({ undo: null, isTakenBack: true });
};
const leave = (house: Guest, more: Values = {}): void => {
  house.days(2);
  house.checkOut([house.stay], more);
};
const issue = (house: Guest): void => {
  const [{ id }] = house.account().invoices as [Row];
  house.call("billing.invoice.issue", {
    invoice: id,
    version: house.get("billing.invoice", id).version,
  });
};

const paid = (channel: string, input: (house: Guest) => Values): Undo => ({
  channel: "billing.collect.reverse",
  open: () => {
    const house = inHouse();
    let movement = "";
    return {
      read: () => [house.folio().left, house.standing()],
      run: () => {
        movement = house.call<{ id: string }>(channel, input(house)).id;
      },
      back: () => reversePayment(house, movement),
    };
  },
});

const CASES: Readonly<Record<string, Undo>> = {
  "a guest's payment": paid("billing.collect", ({ booking }) => ({
    booking: booking.id,
    amount: tl(1_000),
    method: "cash",
  })),
  "a debt written by hand": {
    channel: "party.charge.reverse",
    open: () => {
      const house = inHouse();
      const { id: guest } = house.add("party.account", {
        name: "Mehmet Kaya",
        kind: "guest",
      });
      let charge: string;
      return {
        read: () =>
          house.call<{ balance: number; debts: unknown[] }>(
            "party.account.state",
            { guest }
          ),
        run: () => {
          ({ id: charge } = house.call<Row>("party.charge", {
            guest,
            amount: tl(500),
            date: on(0),
            description: "Kırılan ayna",
          }));
        },
        back: () => {
          house.call("party.charge.reverse", { charge });
        },
      };
    },
  },
  "a line of an account": {
    channel: "folio.correct",
    open: () => {
      const house = inHouse();
      return {
        read: () => [house.folio().charged, house.standing()],
        run: house.post,
        back: () => {
          const [line] = house.standing() as [Line];
          house.call("folio.correct", { line: line.id, reason: "Yanlış" });
        },
      };
    },
  },
  "a line moved to another account": {
    channel: "folio.transfer",
    open: () => {
      const house = inHouse();
      house.post();
      house.post();
      const { id: main } = house.folio();
      const [first] = house.standing() as [Line];
      const { id: other } = house.call<{ id: string }>("folio.split", {
        folio: main,
        lines: [first.id],
        title: "Ek hesap",
      });
      const linesOf = (folio: string): Line[] =>
        house
          .call<{ lines: Line[] }>("folio.detail", { folio })
          .lines.filter(({ isStanding }) => isStanding);
      const move = (from: string, to: string): void => {
        house.call("folio.transfer", {
          lines: [(linesOf(from).at(-1) as Line).id],
          to,
        });
      };
      return {
        read: () =>
          [main, other].map((folio) =>
            linesOf(folio).map(({ about, amount }) => [about, amount])
          ),
        run: () => move(main, other),
        back: () => move(other, main),
      };
    },
  },
  "an account closed": {
    channel: "folio.reopen",
    open: () => {
      const house = inHouse();
      leave(house, { withInvoice: true });
      const { id: folio } = house.folio();
      house.call("folio.reopen", { folio });
      const read = (): unknown => [
        house.folio().state,
        house.list("billing.invoice").total,
      ];
      return {
        read,
        run: () => {
          house.call("folio.close", { folio });
        },
        back: () => {
          expect(house.account().canReopen).toBe(true);
          house.call("folio.reopen", { folio });
          expect(house.account().canReopen).toBe(false);
        },
      };
    },
  },
  "a check-out, with the draft it made": {
    channel: "stays.checkOut.reverse",
    open: () => {
      const house = inHouse();
      house.days(2);
      return {
        read: () => [
          house.firstRoom(house.booking).state,
          house.list("billing.invoice").total,
          house.canReturn(),
        ],
        run: () => {
          house.checkOut([house.stay], { withInvoice: true });
        },
        back: () => {
          expect(house.canReturn()).toBe(true);
          house.call("stays.checkOut.reverse", house.reverseOut);
        },
      };
    },
  },
  "a check-in": {
    channel: "stays.checkIn.reverse",
    open: () => {
      const house = smallHotel();
      const booking = house.book([house.want(house.standard, 0, 2)]);
      const room = () =>
        house.firstRoom(booking) as unknown as Row & { canUndoEntry: boolean };
      return {
        read: () => [
          room()["state"],
          room().canUndoEntry,
          house.list("stays.guest").total,
          house.list("stays.notice").total,
        ],
        run: () => {
          house.checkIn(booking, house.rooms[0]);
        },
        back: () => {
          expect(room().canUndoEntry).toBe(true);
          house.call("stays.checkIn.reverse", { bookingRoom: room().id });
        },
      };
    },
  },
  "a booking given up": {
    channel: "bookings.reopen",
    open: () => {
      const house = smallHotel();
      const booking = house.book([
        house.want(house.standard, 1, 2, { room: house.rooms[0].id }),
      ]);
      const of = { booking: booking.id };
      return {
        read: () => [
          house.detail(booking).booking["state"],
          house.firstRoom(booking).room,
          house.firstRoom(booking).total,
        ],
        run: () => {
          house.call("bookings.cancel", of);
        },
        back: () => {
          house.call("bookings.reopen", of);
        },
      };
    },
  },
  "a reminder ticked off": {
    channel: "messaging.task.reopen",
    open: () => {
      const house = smallHotel();
      const booking = house.book([house.want(house.standard, 0, 1)]);
      const of = { booking: booking.id };
      const { id, version } = house.call<Row>("messaging.task.add", {
        of,
        title: "Geliş saatini sor",
        dueDate: DAY,
      });
      let done = 0;
      return {
        read: () => [
          house.call<Row[]>("messaging.task.list", { of }).map((row) => row.id),
          house.today().items.map(({ group }) => group),
        ],
        run: () => {
          done = house.call<Row>("messaging.task.complete", {
            id,
            version,
          }).version;
        },
        back: () => {
          house.call("messaging.task.reopen", { id, version: done });
        },
      };
    },
  },
  "a guest removed": {
    channel: "party.account:restore",
    open: () => {
      const house = smallHotel();
      const row = house.add("party.account", {
        name: "Silinen Kişi",
        phone: "0532 100 00 01",
      });
      let gone = 0;
      return {
        read: () => house.list("party.account").rows.map(({ id }) => id),
        run: () => {
          gone = house.call<{ version: number }>("party.account:remove", {
            id: row.id,
            version: row.version,
          }).version;
        },
        back: () => {
          house.call("party.account:restore", { id: row.id, version: gone });
        },
      };
    },
  },
};

it.each(Object.entries(CASES))("%s is taken back", (_, { open }) => {
  const { read, run, back } = open();
  const was = read();
  run();
  expect(read()).not.toEqual(was);
  back();
  expect(read()).toEqual(was);
});

describe("what stands offers no reversal", () => {
  it("once its invoice was issued", () => {
    const house = inHouse();
    leave(house, { withInvoice: true });
    expect(house.canReturn()).toBe(true);
    issue(house);
    expect(house.canReturn()).toBe(false);
    expect(house.refusal("stays.checkOut.reverse", house.reverseOut)).toBe(
      "CONFLICT"
    );
    expect(house.account().canReopen).toBe(false);
    expect(house.refusal("folio.reopen", { folio: house.folio().id })).toBe(
      "CONFLICT"
    );
  });

  it("while the company's account of a payment is closed", () => {
    const house = inHouse();
    const firm = house.add("party.account", {
      name: "Örnek Yapı",
      kind: "company",
      phone: null,
    });
    house.call("folio.route", {
      booking: house.booking.id,
      kind: "extra",
      guest: firm.id,
    });
    const { folio: account } = house.call<{ folio: string }>("folio.post", {
      booking: house.booking.id,
      ...EXTRA,
    });
    const total = tl(250);
    const { id: movement } = house.call<{ id: string }>("billing.collect", {
      folio: account,
      amount: total,
      method: "cash",
    });
    leave(house);
    house.call("folio.close", { folio: account, withInvoice: false });
    const company = () =>
      house.call<{ folio: Folio }>("folio.detail", { folio: account }).folio;
    const shown = () => house.call("billing.payment.detail", { movement });
    expect(shown()).toMatchObject({
      undo: null,
      closedAccount: company()["code"],
    });
    expect(
      house.refusal("billing.collect.reverse", { movement, reason: "Yanlış" })
    ).toBe("WRONG_STATUS");
    house.call("folio.reopen", { folio: account });
    expect(shown()).toMatchObject({ closedAccount: null });
    reversePayment(house, movement);
    expect(company().left).toBe(total);
  });

  it("once the day is over", () => {
    const house = inHouse();
    leave(house);
    house.days(1);
    expect(house.canReturn()).toBe(false);
  });

  it("while the room is given to the next guest", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 5)]);
    house.checkOut([house.checkIn(booking, house.rooms[0])]);
    const next = house.book([house.want(house.standard, 0, 1)]);
    house.checkIn(next, house.rooms[0]);
    const room = house.firstRoom(booking);
    expect(room).toMatchObject({ canReturn: false });
    expect(
      house.refusal("stays.checkOut.reverse", { bookingRoom: room.id })
    ).toBe("CONFLICT");
  });
});

it("knows every reversal the screens offer", () => {
  const root = resolve(import.meta.dirname, "../../lib/react");
  const source = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/u.test(file))
    .map((file) => readFileSync(resolve(root, file), "utf8"))
    .join("\n");
  const offered = new Set(
    [
      ...source.matchAll(
        /"([a-zA-Z.-]+(?:\.reverse|\.back|\.reopen|\.restore|:restore|\.undo|\.correct|\.transfer))"/gu
      ),
    ].map(([, channel]) => channel)
  );
  expect([...offered].sort()).toEqual(
    [...new Set(Object.values(CASES).map(({ channel }) => channel))].sort()
  );
  // The undo stack of the open file is no screen's: a ledger row it meets refuses it.
  expect(source).not.toMatch(/UndoButton|onUndone/u);
});
