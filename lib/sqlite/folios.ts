import { uniqueKey } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import { createSequences, createStore } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import type { Kurus } from "@handijitcom/decimal";
import type { AccountId } from "@handijitcom/domain-party";
import {
  ACCOMMODATION_RECORD_TYPES,
  accommodationError,
  GUEST,
  invoicedLines,
  lessShare,
  lodgingTax,
  lodgingTaxRate,
  nightsDue,
  omit,
  ROOM_VAT,
  withLodgingTax,
} from "@handijitcom/engine-accommodation";
import type {
  AgreedNight,
  InvoicedLine,
  LineAbout,
  LodgingTaxRate,
} from "@handijitcom/engine-accommodation";
import { foldTurkish } from "@handijitcom/tr";

import type { BookingRoomRow, BookingRow, Bookings } from "./bookings";
import { refuseClosed } from "./days";
import { ONE, PRICE_OF_KURUS, shownDay } from "./money";
import { followCard } from "./names";
import { ACCOMMODATION_TABLE } from "./schema";
import type { AccommodationWorld } from "./world";

type RouteKind = "room" | "extra";
type FolioKind = "guest" | "company" | "agency";
/** An account of a booking as it is kept (`accommodation_folio`). */
type FolioRow = Row & {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly kind: FolioKind;
  readonly booking_id: string;
  readonly is_main: number;
  readonly account_id: string;
  readonly title: string;
  readonly opened_on: string;
  readonly charged_on: string | null;
  readonly due_on: string | null;
  readonly route_json: string;
  readonly status: "open" | "closed";
  readonly charged: number;
  readonly paid: number;
};
type FolioLineRow = Row & {
  readonly id: string;
  readonly folio_id: string;
  readonly business_date: string;
  readonly kind: string;
  readonly about: LineAbout;
  readonly description: string;
  readonly product_id: string | null;
  readonly qty: number;
  readonly unit_price: number | null;
  readonly amount: number;
  readonly vat_rate: number;
  readonly source_type: string;
  readonly source_id: string | null;
  readonly night_on: string | null;
  readonly reverses_id: string | null;
};
/** A line to be written; what is left out is empty. */
type NewLine = {
  readonly kind: string;
  readonly about: LineAbout;
  readonly description: string;
  readonly amount: number;
  readonly business_date?: string;
  readonly product_id?: string | null;
  readonly qty?: number;
  readonly unit_price?: number | null;
  readonly vat_rate?: number;
  readonly source_type?: string;
  readonly source_id?: string | null;
  readonly night_on?: string | null;
  readonly reverses_id?: string;
  readonly reason?: string;
};

/** What a booking comes to on all its accounts, its nights still to come and the taxes in it. */
type BookingMoney = {
  readonly amount: number;
  readonly paid: number;
  readonly left: number;
  /** What is left on its own account: not what an agency pays for the rooms. */
  readonly guestLeft: number;
};

type Folios = {
  /** The account of the card with this name at this number; null when there is none. */
  readonly knownCard: (person: {
    readonly name: string;
    readonly phone: string;
  }) => string | null;
  readonly need: (folio: string) => FolioRow;
  readonly ofBooking: (booking: string) => readonly FolioRow[];
  /**
   * The booking's own account, opened when there is none, and its payer's card with it. A booking
   * by a contract has the agency's beside it, where its rooms go; so has one a channel pays.
   */
  readonly ensure: (booking: string) => FolioRow;
  /** The account the booking's rooms are written on. */
  readonly roomsOf: (booking: string) => FolioRow;
  /** Whether the agency or the channel the booking came from pays its rooms. */
  readonly isAgencyPaid: (booking: string) => boolean;
  /** A room's nights as whoever pays them is charged: an agency's share is off its own account. */
  readonly billed: (row: BookingRoomRow) => readonly AgreedNight[];
  readonly linesOf: (folio: string) => readonly FolioLineRow[];
  /** The lines that stand: neither taken back nor moved, the money among them. */
  readonly standing: (folio: string) => readonly FolioLineRow[];
  /** Writes lines of a day (default today) on an open account and its debt with them; answers their ids. */
  readonly write: (
    folio: string,
    lines: readonly NewLine[],
    day?: string
  ) => string[];
  /** Writes something sold on the account its kind goes to. */
  readonly postExtra: (
    folio: string,
    extra: {
      readonly product: string | null;
      readonly description: string;
      readonly quantity: number;
      readonly unitPrice: number;
      readonly vatRate: number;
      /** The day it was served. */
      readonly on: string;
    }
  ) => { readonly folio: string; readonly line: string };
  readonly discount: (
    folio: string,
    line: string | null,
    amount: number,
    reason: string
  ) => string;
  /** Takes a line back, its tax with it, and writes the right amount when there is one. */
  readonly correct: (line: string, reason: string, amount: number) => void;
  readonly transfer: (lines: readonly string[], to: string) => void;
  readonly split: (
    folio: string,
    lines: readonly string[],
    to: { readonly account: string | null; readonly title: string }
  ) => string;
  readonly route: (
    booking: string,
    kind: RouteKind,
    account: string | null
  ) => void;
  /** Writes the nights of a room that are over; a guest who leaves has at least one. */
  readonly postNights: (row: BookingRoomRow, isLeaving?: boolean) => number;
  /** Takes a room's nights off the accounts: the guest never came in. */
  readonly unpostNights: (row: BookingRoomRow) => void;
  /** Every night of the house that is over and on no account yet. */
  readonly postHouse: () => number;
  /** What is still to be written on an account for its booking's rooms. */
  readonly coming: (folio: FolioRow) => number;
  /** The money of the bookings of a list, read for all of them at once. */
  readonly moneyOf: (
    bookings: readonly string[]
  ) => ReadonlyMap<string, BookingMoney>;
  /** The nights that would be written now, by the account they go to. */
  readonly due: (
    rows: readonly BookingRoomRow[]
  ) => ReadonlyMap<string | null, number>;
  /** A payment or its taking back; a guest's closed account that is still owed takes it too. */
  readonly writeMoney: (folio: string, line: NewLine) => void;
  readonly close: (
    folio: string,
    how: {
      /** The day a company pays in; null: none was given. */
      readonly dueOn: string | null;
      /** What a guest still owes stays as their debt. */
      readonly asDebt: boolean;
    }
  ) => void;
  readonly reopen: (folio: string) => void;
  readonly invoiced: (folio: string) => readonly InvoicedLine[];
};

const FOLIO = ACCOMMODATION_RECORD_TYPES.folio;

/** What a payer's ledger still has open of an account. */
const OPEN_DEBT = `COALESCE((SELECT o.open_amount FROM party_movement m
  JOIN party_open_item o ON o.movement_id = m.id
  WHERE m.source_type = '${FOLIO}' AND m.source_id = t.id LIMIT 1), 0)`;
/**
 * What is left to pay: a guest's is on the account itself; a company pays its closed account
 * from its own page, so its ledger says it.
 */
const FOLIO_LEFT = `(CASE WHEN t.kind = 'guest' OR t.charged = 0 THEN t.charged - t.paid ELSE ${OPEN_DEBT} END)`;
/** The rows of many bookings, by the booking they are of. */
const byBooking = <One extends { readonly booking_id: string }>(
  rows: readonly One[]
): ReadonlyMap<string, readonly One[]> => {
  const found = new Map<string, One[]>();
  for (const row of rows) {
    const known = found.get(row.booking_id);
    if (known === undefined) found.set(row.booking_id, [row]);
    else known.push(row);
  }
  return found;
};
/** The rooms of a booking, by their numbers. */
const roomsOfBooking = (booking: string): string =>
  `(SELECT group_concat(code, ', ') FROM (SELECT DISTINCT m.code AS code
    FROM accommodation_booking_room r JOIN accommodation_room m ON m.id = r.room_id
    WHERE r.booking_id = ${booking} AND r.deleted_at IS NULL
      AND r.status NOT IN ('cancelled','no_show') ORDER BY m.code_key))`;

const balanceOf = ({ charged, paid }: FolioRow): number => charged - paid;
const nightsOfRow = (row: BookingRoomRow): readonly AgreedNight[] =>
  JSON.parse(row.nights_json) as AgreedNight[];

/**
 * The accounts of the bookings (engine document sections 3.4 and 3.5): the one place that writes
 * `folio` and `folio_line`. Every line moves the account's own sums and its one debt on the
 * payer's ledger in the same transaction.
 */
const createFolios = (
  world: AccommodationWorld,
  bookings: Bookings
): Folios => {
  const { clock, data, days, services, setting } = world;
  const { ledger, accounts, contacts } = services.party;
  const folios = createStore(data, ACCOMMODATION_TABLE.folio);
  const lines = createStore(data, ACCOMMODATION_TABLE.folio_line);
  const sequences = createSequences(data);

  const need: Folios["need"] = (id) => {
    const row = folios.get(id) as FolioRow | null | undefined;
    if (row === null || row === undefined || row["deleted_at"] !== null)
      throw accommodationError("NOT_FOUND", "Hesap bulunamadı.");
    return row;
  };
  const needOpen = (id: string): FolioRow => {
    const row = need(id);
    if (row.status === "closed")
      throw accommodationError(
        "WRONG_STATUS",
        `${row.code} kapalı; değiştirmek için hesabı yeniden açın.`
      );
    return row;
  };
  const ofBooking: Folios["ofBooking"] = (booking) =>
    folios.list({
      where: "booking_id = ?",
      params: [booking],
      orderBy: "is_main DESC, created_at, id",
    }) as FolioRow[];
  const mainOf = (booking: string): FolioRow | undefined =>
    ofBooking(booking).find(({ is_main }) => is_main === 1);
  const linesOf: Folios["linesOf"] = (folio) =>
    lines.list({
      where: "folio_id = ?",
      params: [folio],
      orderBy: "business_date, created_at, id",
    }) as FolioLineRow[];
  const standing: Folios["standing"] = (folio) => {
    const all = linesOf(folio);
    const gone = new Set(all.map(({ reverses_id }) => reverses_id));
    return all.filter(
      ({ id, reverses_id }) => reverses_id === null && !gone.has(id)
    );
  };
  const needLine = (id: string): FolioLineRow => {
    const row = lines.get(id) as FolioLineRow | null | undefined;
    if (row === null || row === undefined)
      throw accommodationError("NOT_FOUND", "Hesap hareketi bulunamadı.");
    if (!standing(row.folio_id).some((one) => one.id === id))
      throw accommodationError(
        "CONFLICT",
        "Bu hareket geri alınmış ya da taşınmış; sayfayı yenileyin."
      );
    return row;
  };

  const kindOf = (account: string): FolioKind => {
    const kind = world.record(GUEST.id).get(account)?.["kind"];
    return kind === "guest" || kind === "agency" ? kind : "company";
  };
  const open = (
    booking: string,
    account: string,
    { isMain, title }: { readonly isMain: boolean; readonly title: string }
  ): FolioRow => {
    const { text: code } = sequences.next(FOLIO, { prefix: "HS-", width: 6 });
    const { id } = folios.insert({
      code,
      code_key: uniqueKey(code),
      kind: kindOf(account),
      booking_id: booking,
      is_main: isMain,
      account_id: account,
      title,
      opened_on: clock.today(),
      status: "open",
      paid: 0,
    });
    return need(id as string);
  };
  const knownCard: Folios["knownCard"] = ({ name, phone }) => {
    if (phone === "") return null;
    const known = contacts
      .suggestDuplicates({ phone, name })
      .find(
        ({ contact }) =>
          contact.phoneE164 === phone &&
          foldTurkish(contact.name) === foldTurkish(name)
      )?.contact;
    return known === undefined ? null : accounts.ensure(known.id).id;
  };
  /** The card of who booked: the one chosen, the same name at the same number, or a new one. */
  const payerOf = ({
    account_id: chosen,
    contact_name: name,
    phone_e164: phone,
  }: BookingRow): string => {
    if (chosen !== null) return chosen;
    return (
      knownCard({ name, phone }) ??
      world.record(GUEST.id).save(
        {
          id: null,
          version: null,
          values: { name, kind: "guest", phone: phone === "" ? null : phone },
        },
        null
      )
    );
  };
  const route: Folios["route"] = (booking, kind, account) => {
    const main = ensure(booking);
    const routes = JSON.parse(main.route_json) as Partial<
      Record<RouteKind, string>
    >;
    const rest = omit(routes, kind);
    const isOwn = account === null || account === main.account_id;
    const target = isOwn
      ? null
      : (ofBooking(booking).find(
          ({ account_id, is_main, status }) =>
            account_id === account && is_main === 0 && status === "open"
        ) ??
        open(booking, account, {
          isMain: false,
          title: (
            world.record(GUEST.id).get(account) as Readonly<
              Record<string, unknown>
            >
          )["name"] as string,
        }));
    folios.update(main.id, main.version, {
      route_json: JSON.stringify(
        target === null ? rest : { ...rest, [kind]: target.id }
      ),
    });
  };
  const ensure: Folios["ensure"] = (booking) => {
    const found = mainOf(booking);
    if (found !== undefined) return found;
    const head = bookings.need(booking);
    const account = payerOf(head);
    // Written even when it names the card already: an undo of an older step stops here.
    bookings.update(booking, head.version, {
      account_id: account,
      has_folio: true,
    });
    const main = open(booking, account, {
      isMain: true,
      title: head.contact_name,
    });
    if (head.payer_id === null) return main;
    route(booking, "room", head.payer_id);
    return need(main.id);
  };

  /**
   * What an account comes to after its lines: its own sums and its debt on the ledger. The debt
   * changes on the day it is given, so the days before keep what was owed on them: a night's is its
   * own, a line taken back or moved to another account is today's.
   */
  const settle = (folio: string, on = clock.today()): void => {
    const row = need(folio);
    const all = linesOf(folio);
    const sum = (isPaid: boolean): number =>
      all
        .filter(({ about }) => (about === "money") === isPaid)
        .reduce((total, { amount }) => total + amount, 0);
    const charged = sum(false);
    const rooms = all
      .filter(({ about }) => about === "room" || about === "room_discount")
      .reduce((total, { amount }) => total + amount, 0);
    if (rooms < 0 || charged < 0)
      throw accommodationError(
        "INVALID",
        "Hesaptaki indirim, kalan ücreti aşıyor; önce indirimi geri alın.",
        "amount"
      );
    // An account that owes nothing yet, or no more, begins to owe on this day.
    const chargedOn = row.charged === 0 ? on : (row.charged_on as string);
    folios.update(folio, row.version, {
      charged,
      paid: 0 - sum(true),
      charged_on: chargedOn,
    });
    ledger.setSourceDebt({
      accountId: row.account_id as AccountId,
      sourceType: FOLIO,
      sourceId: folio,
      amount: charged as Kurus,
      date: chargedOn,
      reference: row.code,
      reversedOn: on,
    });
    // Money taken before the debt was there closes it now.
    ledger.settle(row.account_id as AccountId);
  };
  const insert = (folio: string, line: NewLine): string =>
    lines.insert({
      folio_id: folio,
      business_date: clock.today(),
      qty: ONE,
      ...line,
    })["id"] as string;
  const write: Folios["write"] = (folio, added, day) => {
    needOpen(folio);
    const ids = added.map((line) => insert(folio, line));
    settle(folio, day);
    return ids;
  };

  /** The account of the booking a kind of line goes to. */
  const targetOf = (main: FolioRow, kind: RouteKind): FolioRow => {
    const { [kind]: routed } = JSON.parse(main.route_json) as Partial<
      Record<RouteKind, string>
    >;
    return routed === undefined ? main : need(routed);
  };
  const roomsOf: Folios["roomsOf"] = (booking) =>
    targetOf(ensure(booking), "room");
  const isAgencyPaid: Folios["isAgencyPaid"] = (booking) => {
    const { payer_id: payer } = bookings.need(booking);
    if (payer === null) return false;
    const main = mainOf(booking);
    // Before there is an account, the rooms are to go to the agency's.
    return main === undefined || targetOf(main, "room").account_id === payer;
  };
  /** The agency's share that comes off a room's price where it is written; 0: none does. */
  const shareOf = (booking: string): number =>
    isAgencyPaid(booking) ? bookings.need(booking).commission_pct : 0;
  const billed: Folios["billed"] = (row) => {
    const share = shareOf(row.booking_id);
    return nightsOfRow(row).map(({ on, amount }) => ({
      on,
      amount: lessShare(amount, share),
    }));
  };
  const taxOn = (on: string): number =>
    lodgingTaxRate(setting<readonly LodgingTaxRate[]>("folio.lodgingTax"), on);
  /** A line of a room's price, and the lodging tax that goes with it. */
  const withTax = (folio: string, line: NewLine, on: string): string => {
    const id = insert(folio, line);
    const rate = taxOn(on);
    const amount = lodgingTax(line.amount, rate);
    if (amount !== 0)
      insert(folio, {
        kind: line.kind === "room" ? "lodging_tax" : line.kind,
        about: "lodging_tax",
        description: `Konaklama vergisi (%${String(rate / 100)})`,
        amount,
        source_type: ACCOMMODATION_RECORD_TYPES.folioLine,
        source_id: id,
        ...(line.business_date === undefined
          ? {}
          : { business_date: line.business_date }),
        ...(line.night_on === undefined ? {} : { night_on: line.night_on }),
      });
    return id;
  };
  /** A stayed room by its number; a room sold by its name has that alone. */
  const roomNameOf = (bookingRoom: string): string => {
    const { hidden, room, type } = data.db
      .prepare(
        `SELECT m.code AS room, y.name AS type, y.hidden AS hidden FROM accommodation_booking_room r
         JOIN accommodation_room_type y ON y.id = r.room_type_id
         JOIN accommodation_room m ON m.id = r.room_id WHERE r.id = ?`
      )
      .get(bookingRoom) as { hidden: number; room: string; type: string };
    return hidden === 1 ? type : `Oda ${room} ${type}`;
  };

  const dueOf = (
    row: BookingRoomRow,
    isLeaving: boolean
  ): readonly AgreedNight[] =>
    nightsDue(billed(row), {
      postedUntil: row.posted_until,
      today: clock.today(),
      isLeaving,
    });
  const postNights: Folios["postNights"] = (row, isLeaving = false) => {
    const nights = dueOf(row, isLeaving);
    const last = nights.at(-1);
    if (last === undefined) return 0;
    const target = needOpen(targetOf(ensure(row.booking_id), "room").id).id;
    const name = roomNameOf(row.id);
    const share = shareOf(row.booking_id);
    const off =
      share === 0
        ? ""
        : `, %${(share / 100).toLocaleString("tr-TR")} komisyon düşülmüş`;
    // A night written before a check-in was taken back is written again today, as a correction.
    const again = new Set(
      (
        data.db
          .prepare(
            "SELECT night_on FROM accommodation_folio_line WHERE source_id = ? AND kind = 'room' AND reverses_id IS NULL"
          )
          .all(row.id) as { night_on: string }[]
      ).map(({ night_on }) => night_on)
    );
    for (const { on, amount } of nights) {
      const isAgain = again.has(on);
      withTax(
        target,
        {
          kind: isAgain ? "correction" : "room",
          about: "room",
          description: `${name}, ${shownDay(on)} gecesi${off}`,
          business_date: isAgain ? clock.today() : on,
          amount,
          unit_price: amount * PRICE_OF_KURUS,
          vat_rate: ROOM_VAT,
          source_type: ACCOMMODATION_RECORD_TYPES.bookingRoom,
          source_id: row.id,
          night_on: on,
        },
        on
      );
      settle(target, isAgain ? clock.today() : on);
    }
    bookings.updateRoom(bookings.needRoom(row.id), {
      posted_until: addDays(last.on, 1),
    });
    return nights.length;
  };

  /** What belongs to a line and goes where it goes: the tax of a night or of a discount. */
  const withCompanions = (line: FolioLineRow): FolioLineRow[] => [
    line,
    ...standing(line.folio_id).filter(
      ({ about, source_id }) =>
        source_id === line.id &&
        (about === "lodging_tax" || about === "extra_discount")
    ),
  ];
  /** Takes lines back today, what belongs to them too. */
  const takeOff = (folio: string, line: FolioLineRow, why: string): void => {
    for (const one of withCompanions(line))
      insert(
        folio,
        reversal(
          one,
          // A line that came from another account is put right here, not sent back.
          one.kind === "transfer_in" ? "correction" : one.kind,
          `${one.description} (geri alındı)`,
          why
        )
      );
  };
  const refuseAlone = ({ about }: FolioLineRow): void => {
    if (about === "money")
      throw accommodationError(
        "WRONG_STATUS",
        "Tahsilat, ödeyenin hesabında kalır; yanlışsa tahsilatı geri alın."
      );
    if (about === "lodging_tax")
      throw accommodationError(
        "WRONG_STATUS",
        "Konaklama vergisi, gecesiyle birlikte değişir."
      );
  };
  const reversal = (
    line: FolioLineRow,
    kind: string,
    description: string,
    reason: string
  ): NewLine => ({
    kind,
    about: line.about,
    description,
    amount: -line.amount,
    // Taken off today: the day behind stays as it was.
    product_id: line.product_id,
    qty: line.qty,
    unit_price: line.unit_price,
    vat_rate: line.vat_rate,
    source_type: line.source_type,
    source_id: line.source_id,
    night_on: line.night_on,
    reverses_id: line.id,
    reason,
  });

  const transfer: Folios["transfer"] = (moved, to) => {
    const target = needOpen(to);
    const chosen = moved.map(needLine);
    const sources = new Set(chosen.map(({ folio_id }) => folio_id));
    if (sources.has(to))
      throw accommodationError("INVALID", "Hareket zaten bu hesapta.", "to");
    for (const line of chosen) {
      refuseAlone(line);
      if (line.about === "room_discount" || line.about === "extra_discount")
        throw accommodationError(
          "WRONG_STATUS",
          "İndirim taşınmaz; geri alıp öteki hesaba yazın."
        );
      const from = needOpen(line.folio_id);
      let parent: string | null = null;
      for (const one of withCompanions(line)) {
        insert(
          from.id,
          reversal(
            one,
            "transfer_out",
            `${one.description} → ${target.code}`,
            ""
          )
        );
        const id = insert(to, {
          kind: "transfer_in",
          about: one.about,
          description: one.description,
          amount: one.amount,
          product_id: one.product_id,
          qty: one.qty,
          unit_price: one.unit_price,
          vat_rate: one.vat_rate,
          source_type: one.source_type,
          source_id: parent ?? one.source_id,
          night_on: one.night_on,
        });
        parent ??= id;
      }
    }
    for (const folio of [...sources, to]) settle(folio);
  };

  /** Whether the booking's rooms still write on this account. */
  const isWritten = (folio: FolioRow): boolean => {
    const main = mainOf(folio.booking_id) as FolioRow;
    const { room, extra } = JSON.parse(main.route_json) as Partial<
      Record<RouteKind, string>
    >;
    const isTarget = folio.is_main === 1 || [room, extra].includes(folio.id);
    return (
      isTarget &&
      bookings
        .rowsOf(folio.booking_id)
        .some(({ status }) => status === "active" || status === "in_house")
    );
  };

  return {
    knownCard,
    need,
    ofBooking,
    ensure,
    roomsOf,
    isAgencyPaid,
    billed,
    linesOf,
    standing,
    write,
    postExtra: (folio, extra) => {
      refuseClosed(days, extra.on, "on");
      const from = needOpen(folio);
      // Written on the booking's own account, it goes where the extras go.
      const target =
        from.is_main === 1 ? needOpen(targetOf(from, "extra").id) : from;
      const amount = Math.round(
        (extra.unitPrice * extra.quantity) / (ONE * PRICE_OF_KURUS)
      );
      const [line] = write(
        target.id,
        [
          {
            kind: "extra",
            about: "extra",
            description: extra.description,
            amount,
            business_date: extra.on,
            product_id: extra.product,
            qty: extra.quantity,
            unit_price: extra.unitPrice,
            vat_rate: extra.vatRate,
          },
        ],
        extra.on
      ) as [string];
      return { folio: target.id, line };
    },
    discount: (folio, line, amount, reason) => {
      needOpen(folio);
      const all = standing(folio);
      const isRoom = line === null;
      const of = all.filter(({ id, about }) =>
        isRoom ? about === "room" : id === line && about === "extra"
      );
      const already = all.filter(({ about, source_id }) =>
        isRoom
          ? about === "room_discount"
          : about === "extra_discount" && source_id === line
      );
      const left = [...of, ...already].reduce(
        (sum, each) => sum + each.amount,
        0
      );
      if (amount > left)
        throw accommodationError(
          "INVALID",
          left <= 0
            ? "Bu hesapta indirim yapılacak ücret yok."
            : "İndirim, hareketlerin tutarını aşıyor.",
          "amount"
        );
      const [first] = of as [FolioLineRow];
      const entry: NewLine = {
        kind: "discount",
        about: isRoom ? "room_discount" : "extra_discount",
        description: isRoom
          ? "Oda ücretinde indirim"
          : `${first.description}, indirim`,
        amount: -amount,
        vat_rate: first.vat_rate,
        source_type: isRoom ? "" : ACCOMMODATION_RECORD_TYPES.folioLine,
        source_id: line,
        reason,
      };
      // The tax is on the price that is paid.
      const id = isRoom
        ? withTax(folio, entry, first.night_on as string)
        : insert(folio, entry);
      settle(folio);
      return id;
    },
    correct: (id, reason, amount) => {
      const line = needLine(id);
      refuseAlone(line);
      needOpen(line.folio_id);
      if (
        amount > 0 &&
        (line.about === "room_discount" || line.about === "extra_discount")
      )
        throw accommodationError(
          "INVALID",
          "İndirim yalnız geri alınır; doğrusunu yeniden yazın.",
          "amount"
        );
      takeOff(line.folio_id, line, reason);
      if (amount > 0) {
        const entry: NewLine = {
          kind: "correction",
          about: line.about,
          description: line.description,
          amount,
          product_id: line.product_id,
          vat_rate: line.vat_rate,
          source_type: line.source_type,
          source_id: line.source_id,
          night_on: line.night_on,
          reason,
        };
        if (line.about === "room")
          withTax(line.folio_id, entry, line.night_on as string);
        else insert(line.folio_id, entry);
      }
      settle(line.folio_id);
    },
    transfer,
    split: (folio, moved, { account, title }) => {
      const from = needOpen(folio);
      const added = open(from.booking_id, account ?? from.account_id, {
        isMain: false,
        title,
      }).id;
      transfer(moved, added);
      return added;
    },
    route,
    postNights,
    unpostNights: (row) => {
      if (row.posted_until === null) return;
      for (const { id } of ofBooking(row.booking_id)) {
        const nights = standing(id).filter(
          ({ about, source_id }) => about === "room" && source_id === row.id
        );
        if (nights.length === 0) continue;
        needOpen(id);
        for (const night of nights) takeOff(id, night, "Giriş geri alındı");
        settle(id);
      }
      bookings.updateRoom(row, { posted_until: null });
    },
    postHouse: () => {
      const today = clock.today();
      const rows = data.db
        .prepare(
          `SELECT id FROM accommodation_booking_room INDEXED BY accommodation_booking_room_live_idx
           WHERE status IN ('active','in_house') AND status = 'in_house' AND deleted_at IS NULL
             AND arrival_on < ?1
             AND COALESCE(posted_until, arrival_on) < MIN(departure_on, ?1)
           ORDER BY arrival_on, id`
        )
        .all(today) as { id: string }[];
      return rows.reduce(
        (count, { id }) => count + postNights(bookings.needRoom(id)),
        0
      );
    },
    moneyOf: (ids) => {
      const asked = JSON.stringify(ids);
      const rates = setting<readonly LodgingTaxRate[]>("folio.lodgingTax");
      const heads = data.db
        .prepare(
          `SELECT id, payer_id, commission_pct FROM accommodation_booking
           WHERE id IN (SELECT value FROM json_each(?))`
        )
        .all(asked) as Pick<BookingRow, "commission_pct" | "id" | "payer_id">[];
      const accountsOf = byBooking(
        data.db
          .prepare(
            `SELECT t.*, ${FOLIO_LEFT} AS "left" FROM accommodation_folio t
             WHERE t.booking_id IN (SELECT value FROM json_each(?)) AND t.deleted_at IS NULL`
          )
          .all(asked) as (FolioRow & { left: number })[]
      );
      const roomsOfAll = byBooking(
        data.db
          .prepare(
            `SELECT booking_id, nights_json, posted_until FROM accommodation_booking_room
             WHERE booking_id IN (SELECT value FROM json_each(?)) AND deleted_at IS NULL
               AND status IN ('active','in_house')`
          )
          .all(asked) as BookingRoomRow[]
      );
      return new Map(
        heads.map(({ commission_pct, id, payer_id }) => {
          const all = accountsOf.get(id) ?? [];
          const main = all.find(({ is_main }) => is_main === 1);
          const { room } = JSON.parse(main?.route_json ?? "{}") as Partial<
            Record<RouteKind, string>
          >;
          const target = all.find((one) => one.id === room) ?? main;
          const isPaidByPayer =
            payer_id !== null &&
            (target === undefined || target.account_id === payer_id);
          const share = isPaidByPayer ? commission_pct : 0;
          const coming = (roomsOfAll.get(id) ?? []).reduce(
            (sum, row) =>
              sum +
              withLodgingTax(
                nightsOfRow(row)
                  .filter(({ on }) => on >= (row.posted_until ?? ""))
                  .map(({ on, amount }) => ({
                    on,
                    amount: lessShare(amount, share),
                  })),
                rates
              ).total,
            0
          );
          const charged = all.reduce((sum, one) => sum + one.charged, 0);
          const left = all.reduce((sum, one) => sum + one.left, 0) + coming;
          const isOnOwn = !isPaidByPayer && target === main;
          return [
            id,
            {
              amount: charged + coming,
              paid: charged + coming - left,
              left,
              guestLeft: (main?.left ?? 0) + (isOnOwn ? coming : 0),
            },
          ];
        })
      );
    },
    coming: (folio) => {
      const main = mainOf(folio.booking_id) as FolioRow;
      if (targetOf(main, "room").id !== folio.id) return 0;
      const rates = setting<readonly LodgingTaxRate[]>("folio.lodgingTax");
      return bookings
        .rowsOf(folio.booking_id)
        .filter(({ status }) => status === "active" || status === "in_house")
        .reduce((sum, row) => {
          const from = row.posted_until ?? "";
          return (
            sum +
            withLodgingTax(
              billed(row).filter(({ on }) => on >= from),
              rates
            ).total
          );
        }, 0);
    },
    due: (rows) => {
      const rates = setting<readonly LodgingTaxRate[]>("folio.lodgingTax");
      const found = new Map<string | null, number>();
      for (const row of rows) {
        const main = mainOf(row.booking_id);
        const target = main === undefined ? null : targetOf(main, "room").id;
        found.set(
          target,
          (found.get(target) ?? 0) +
            withLodgingTax(dueOf(row, true), rates).total
        );
      }
      return found;
    },
    writeMoney: (folio, line) => {
      if (need(folio).kind !== "guest") needOpen(folio);
      insert(folio, line);
      settle(folio);
    },
    close: (folio, { asDebt, dueOn }) => {
      const row = needOpen(folio);
      if (isWritten(row))
        throw accommodationError(
          "BLOCKED",
          "Misafir içerideyken ya da beklenirken hesap kapanmaz; önce çıkışını yapın.",
          undefined,
          { reason: "inHouse" }
        );
      const balance = balanceOf(row);
      if (row.kind === "guest" && (asDebt ? balance < 0 : balance !== 0))
        throw accommodationError(
          "BLOCKED",
          balance > 0
            ? "Hesapta kalan borç var; tahsil edin ya da borç yazın."
            : "Misafirin fazla ödemesi var; önce iade edin.",
          undefined,
          { reason: "openBalance", balance }
        );
      const due = row.kind === "guest" ? null : dueOn;
      folios.update(folio, row.version, {
        status: "closed",
        closed_on: clock.today(),
        due_on: due,
      });
      if (due !== null && row.charged > 0)
        ledger.setSourceDebt({
          accountId: row.account_id as AccountId,
          sourceType: FOLIO,
          sourceId: folio,
          amount: row.charged as Kurus,
          date: row.charged_on as string,
          reference: row.code,
          dueOn: due,
        });
    },
    reopen: (folio) => {
      const row = need(folio);
      if (row.status === "open")
        throw accommodationError("WRONG_STATUS", "Hesap zaten açık.");
      folios.update(folio, row.version, {
        status: "open",
        closed_on: null,
        due_on: null,
      });
      followCard(data, "folio", folio);
    },
    invoiced: (folio) =>
      invoicedLines(
        standing(folio).map((line) => ({
          id: line.id,
          about: line.about,
          description: line.description,
          quantity: line.qty,
          unitPrice: line.unit_price,
          amount: line.amount,
          vatRate: line.vat_rate,
          isCardless: line.about === "extra" && line.product_id === null,
          sourceId: line.source_id,
          nightOn: line.night_on,
        })),
        roomNameOf
      ),
  };
};

export type {
  BookingMoney,
  FolioLineRow,
  FolioRow,
  Folios,
  NewLine,
  RouteKind,
};
export { balanceOf, createFolios, FOLIO, FOLIO_LEFT, roomsOfBooking };
