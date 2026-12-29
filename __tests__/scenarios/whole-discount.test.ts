import { describe, expect, it } from "vitest";

import { on, openHouse, tl } from "../support/house";
import type { Row, Values } from "../support/house";

/** A night is 1.100 TL with its VAT and 10 TL lodging tax beside it. */
const NIGHT = 1_110;
type Line = {
  id: string;
  about: string;
  amount: number;
  business_date: string;
  description: string;
  source_type: string;
  isStanding: boolean;
};
type Account = Row & { charged: number; left: number; coming: number };

const open = (nights = 2, more: Values = {}) => {
  const house = openHouse();
  const standard = house.type("Standart", { max_adults: 3 });
  const rooms = ["101", "102"].map((code) => house.room(standard, code));
  house.prices([{ roomTypeId: standard.id, price: tl(1_100) }]);
  const booking = house.book([house.want(standard, 0, nights)], more);
  const give = (discount: Values | null): { before: unknown } =>
    house.call("bookings.discount", { booking: booking.id, discount });
  const enter = (): string => {
    house.call("folio.open", { booking: booking.id });
    return house.checkIn(booking, rooms[0] as Row);
  };
  const post = (lira: number, description = "Çamaşır") =>
    house.call<{ line: string }>("folio.post", {
      booking: booking.id,
      description,
      unitPrice: lira * 10_000,
    }).line;
  const accounts = (): Account[] =>
    house.call("folio.ofBooking", { booking: booking.id });
  const lines = (folio = accounts()[0]?.id): Line[] =>
    house
      .call<{ lines: Line[] }>("folio.detail", { folio })
      .lines.filter(({ isStanding }) => isStanding);
  const listed = () => {
    const row = house.list("bookings.booking").rows[0] as Row;
    return [row["discount"], row["amount"], row["left"]];
  };
  /** What the account and the nights to come say together is what the list says. */
  const adds = (): number => {
    const sum = accounts().reduce(
      (total, { charged, coming }) => total + charged + coming,
      0
    );
    expect(listed()[1]).toBe(sum);
    return sum;
  };
  return {
    accounts,
    adds,
    booking,
    enter,
    give,
    house,
    lines,
    listed,
    post,
    rooms: rooms as [Row, Row],
    standard,
  };
};

describe("a discount of a whole booking", () => {
  it("is in the list before there is an account", () => {
    const { give, listed } = open();
    expect(listed()).toEqual([null, tl(2 * NIGHT), tl(2 * NIGHT)]);
    expect(give({ rate: 1_000 }).before).toBeNull();
    expect(listed()).toEqual([tl(222), tl(1_998), tl(1_998)]);
    expect(give({ amount: tl(220) }).before).toEqual({ rate: 1_000 });
    expect(listed()).toEqual([tl(220), tl(2_000), tl(2_000)]);
    expect(give(null).before).toEqual({ amount: tl(220) });
    expect(listed()).toEqual([null, tl(2 * NIGHT), tl(2 * NIGHT)]);
  });

  it("comes with each night and each extra on its own day", () => {
    const { adds, enter, give, house, lines, post } = open();
    give({ rate: 1_000 });
    enter();
    expect(adds()).toBe(tl(1_998));
    house.days(1);
    house.call("folio.postNights");
    expect(adds()).toBe(tl(1_998));
    post(150);
    expect(adds()).toBe(tl(1_998 + 135));
    house.days(1);
    house.call("folio.postNights");
    expect(adds()).toBe(tl(1_998 + 135));
    const off = lines().filter(
      ({ source_type }) => source_type === "accommodation.discount"
    );
    expect(
      off.map(({ about, amount, business_date }) => [
        about,
        amount,
        business_date,
      ])
    ).toEqual([
      ["room_discount", -tl(110), on(0)],
      ["lodging_tax", -tl(1), on(0)],
      ["extra_discount", -tl(15), on(1)],
      ["room_discount", -tl(110), on(1)],
      ["lodging_tax", -tl(1), on(1)],
    ]);
    expect(off[2]?.description).toBe("Çamaşır, iskonto (%10)");
  });

  it("given after some nights is today's: the days behind stay", () => {
    const { adds, enter, give, house, lines } = open(3);
    enter();
    house.days(2);
    house.call("folio.postNights");
    const income = () =>
      house.report("income", {
        period: { from: on(0), to: on(1) },
      }).totals;
    const before = income();
    give({ amount: tl(330) });
    expect(income()).toEqual(before);
    expect(adds()).toBe(tl(3 * NIGHT - 330));
    // The guest pays exactly so much less, the lodging tax in it.
    const off = lines().filter(({ about }) => about === "room_discount");
    expect(off.map(({ business_date }) => business_date)).toEqual([on(2)]);
    give({ rate: 5_000 });
    expect(adds()).toBe(tl((3 * NIGHT) / 2));
    give(null);
    expect(adds()).toBe(tl(3 * NIGHT));
    expect(income()).toEqual(before);
  });

  it("takes the whole price off to the last kuruş", () => {
    const { accounts, enter, give, house } = open(3, {});
    enter();
    house.days(2);
    house.call("folio.postNights");
    give({ rate: 10_000 });
    expect(accounts()[0]).toMatchObject({ charged: 0, coming: 0 });
    house.days(1);
    house.call("folio.postNights");
    expect(accounts()[0]).toMatchObject({ charged: 0, coming: 0 });
  });

  it("follows a line taken back, a line moved and a night put right", () => {
    const { accounts, adds, enter, give, house, lines, post } = open(1);
    enter();
    const wash = post(200);
    give({ rate: 1_000 });
    house.call("folio.correct", { line: wash, amount: tl(100) });
    expect(adds()).toBe(tl((NIGHT + 100) * 0.9));
    const again = lines().find(({ about }) => about === "extra") as Line;
    const { id: other } = house.call<Row>("folio.split", {
      folio: accounts()[0]?.id,
      lines: [again.id],
      title: "Ayrı",
    });
    expect(adds()).toBe(tl((NIGHT + 100) * 0.9));
    expect(accounts().find(({ id }) => id === other)?.charged).toBe(tl(90));
    house.days(1);
    house.call("folio.postNights");
    const night = lines().find(({ about }) => about === "room") as Line;
    house.call("folio.correct", { line: night.id, amount: tl(550) });
    expect(adds()).toBe(tl((555 + 100) * 0.9));
    // Its own lines change on the booking's page alone.
    const own = lines().find(({ about }) => about === "room_discount") as Line;
    expect(
      house.issue("folio.correct", { line: own.id, amount: 0 }).message
    ).toMatch(/tamamına/u);
  });

  it("is on the invoice to the kuruş and waits for an account to open again", () => {
    const { accounts, enter, give, house, post } = open(3);
    const stay = enter();
    post(33);
    give({ rate: 700 });
    house.days(3);
    const [invoice] = house.checkOut([stay], { withInvoice: true })
      .invoices as [Row];
    const [account] = accounts() as [Account];
    const { document } = house.call<{
      document: { totals: { payable: number; discountTotal: number } };
    }>("billing.invoice.detail", { invoice: invoice.id });
    expect(document.totals.payable).toBe(account.charged);
    expect(document.totals.discountTotal).toBeGreaterThan(0);
    expect(
      house.issue("bookings.discount", {
        booking: account["booking"],
        discount: { rate: 1_000 },
      }).message
    ).toMatch(/kapalı/u);
  });

  it("is never more than there is, nor of a booking given up", () => {
    const { booking, give, house, listed } = open();
    expect(
      house.issue("bookings.discount", {
        booking: booking.id,
        discount: { amount: tl(2 * NIGHT) + 1 },
      }).message
    ).toMatch(/en çok 2\.220,00/u);
    expect(
      house.refusal("bookings.discount", {
        booking: booking.id,
        discount: { rate: 0 },
      })
    ).toBe("INVALID");
    house.setting("bookings.cancelRule", { freeDays: 3, nights: 1 });
    give({ rate: 1_000 });
    // What is kept is of the price the guest was told.
    expect(
      house.call("bookings.cancel.preview", { booking: booking.id })
    ).toMatchObject({ fee: tl(990) });
    house.call("bookings.cancel", { booking: booking.id });
    expect(listed()).toEqual([null, 0, 0]);
    expect(
      house.refusal("bookings.discount", {
        booking: booking.id,
        discount: null,
      })
    ).toBe("WRONG_STATUS");
  });

  it("leaves what an agency pays as its contract says", () => {
    const { house, standard } = open();
    const agency = house.add("party.account", {
      name: "Mavi Tur",
      kind: "agency",
      phone: null,
    });
    const contract = house.add("agency.contract", {
      account: agency.id,
      name: "Kış",
      starts_on: on(0),
      ends_on: on(60),
    });
    const saved = house.call<Row>("pricing.tariff.save", {
      contract: contract.id,
      effectiveFrom: on(0),
      version: null,
      lines: [
        {
          roomTypeId: standard.id,
          board: "BB",
          season: null,
          price: tl(1_000),
          weekend: null,
          single: null,
          extra: null,
          minNights: 1,
        },
      ],
    });
    house.call("pricing.tariff.publish", {
      revision: saved.id,
      version: saved.version,
    });
    house.call("agency.contract.activate", { contract: contract.id });
    const booking = house.book([house.want(standard, 0, 2)], {
      channel: "agency",
      contract: contract.id,
    });
    const ask = { booking: booking.id, discount: { rate: 1_000 } };
    const room = () =>
      house.call<{ discountable: unknown }>("bookings.detail", {
        booking: booking.id,
      }).discountable;
    expect(room()).toEqual({
      most: 0,
      refusal: expect.stringMatching(/^Oda ücretini acenta ödüyor/u) as string,
      closed: false,
    });
    expect(house.issue("bookings.discount", ask).message).toMatch(/acenta/u);
    house.call("folio.post", {
      booking: booking.id,
      description: "Çamaşır",
      unitPrice: 100 * 10_000,
    });
    const amount = () => house.get("bookings.booking", booking.id)["amount"];
    const before = amount() as number;
    expect(room()).toEqual({ most: tl(100), refusal: null, closed: false });
    // The guest's own share is the limit, not what the agency pays.
    expect(
      house.issue("bookings.discount", {
        booking: booking.id,
        discount: { amount: tl(100) + 1 },
      }).message
    ).toBe(
      "Oda ücretini acenta ödüyor; iskonto misafirin ödeyeceği 100,00 TL'yi geçemez."
    );
    house.call("bookings.discount", ask);
    expect(amount()).toBe(before - tl(10));
    // The agency's account is closed with its invoice: the guest's share is still discounted alone.
    const stay = house.checkIn(
      booking,
      house.list("rooms.room").rows[0] as Row
    );
    house.days(2);
    house.checkOut([stay]);
    const folios = house.call<Account[]>("folio.ofBooking", {
      booking: booking.id,
    });
    const agencys = folios.find((folio) => folio["guest"] === agency.id);
    const guests = folios.find((folio) => folio["guest"] !== agency.id);
    house.call("folio.close", { folio: agencys?.id });
    house.call("folio.reopen", { folio: guests?.id });
    house.call("bookings.discount", { ...ask, discount: { rate: 2_000 } });
    expect(amount()).toBe(before - tl(20));
    expect(
      house.call<{ folio: Account }>("folio.detail", { folio: agencys?.id })
        .folio.charged
    ).toBe(agencys?.charged);
  });

  it("is not given to a stay that costs nothing", () => {
    const { house, standard } = open();
    const booking = house.book([
      house.want(standard, 0, 1, { manual: { total: 0, reason: "Tanıdık" } }),
    ]);
    expect(
      house.issue("bookings.discount", {
        booking: booking.id,
        discount: { rate: 1_000 },
      }).message
    ).toBe("Bu rezervasyonda iskonto yapılacak ücret yok.");
  });

  it("stands under the lines of the papers", () => {
    const { accounts, booking, enter, give, house } = open(1);
    const text = (output: string, record: string): string =>
      house
        .call<{ html: string }>("outputs.render", { output, record })
        .html.replace(/<[^>]+>/gu, " ")
        .replace(/\s+/gu, " ");
    expect(text("confirmation", booking.id)).not.toContain("skonto");
    give({ rate: 1_000 });
    expect(text("confirmation", booking.id)).toMatch(
      /Ara toplam: 1\.110,00.+İskonto \(%10\): -111,00.+dahil\): 999,00/u
    );
    enter();
    house.days(1);
    house.call("folio.postNights");
    expect(text("folio-statement", accounts()[0]?.id as string)).toMatch(
      /Ara toplam 1\.110,00.+İskonto \(%10\) -111,00.+Toplam 999,00/u
    );
  });
});
