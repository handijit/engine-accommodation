import {
  accommodationError,
  assignRooms,
  cancelFee,
  discountOf,
  discountOn,
  GUEST,
  withLodgingTax,
  BOOKING,
  BOOKING_ROOM,
  nightCount,
  ROOM,
} from "@handijitcom/engine-accommodation";
import type {
  CancelRule,
  LodgingTaxRate,
  StayDays,
} from "@handijitcom/engine-accommodation";
import { EngineError } from "@handijitcom/engine-kit";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type {
  BookingHead,
  BookingRoomRow,
  Bookings,
  NightAmount,
} from "../bookings";
import { roomsOfBooking } from "../folios";
import type { BookingMoney, Folios } from "../folios";
import {
  accept,
  amount,
  board,
  day,
  discount,
  id,
  isStay,
  kurus,
  method,
  party,
  phone,
  reason,
  stayDays,
  version,
} from "../input";
import { boardLabel } from "../quote";
import type { Payments } from "../payments";
import type { Returns } from "../returns";
import { ACCOMMODATION_TABLE } from "../schema";
import {
  between,
  bookedRoomHas,
  bookingHas,
  inText,
  roomHas,
  searchIn,
} from "../search";
import type { Invoicing } from "../invoicing";
import type { AccommodationWorld } from "../world";
import { AGENCY_NAME, contractTitle } from "./agency";
import { roomTitle } from "./rooms";

/** Where a booking stands: an option is over when its hour is (`$now` is the wall clock). */
const stateSql = (alias: string, now: string): string =>
  `(CASE WHEN ${alias}.status = 'option' AND ${alias}.option_until < '${now}' THEN 'expired' ELSE ${alias}.status END)`;
const nightsSql = (alias: string): string =>
  `CAST(julianday(${alias}.departure_on) - julianday(${alias}.arrival_on) AS INTEGER)`;
/** The day a room's guests left: before the one agreed when they went early. */
const leftOn = (alias: string): string =>
  `(CASE WHEN ${alias}.status = 'checked_out' AND ${alias}.posted_until < ${alias}.departure_on
    THEN ${alias}.posted_until ELSE ${alias}.departure_on END)`;
/** What the nights stayed come to: those not stayed are not asked for. */
const stayedTotal = (alias: string): string =>
  `(CASE WHEN ${alias}.status = 'checked_out' AND ${alias}.posted_until < ${alias}.departure_on
    THEN (SELECT COALESCE(SUM(json_extract(n.value, '$.amount')), 0) FROM json_each(${alias}.nights_json) n
      WHERE json_extract(n.value, '$.on') < ${alias}.posted_until)
    ELSE ${alias}.total END)`;
/** One value of a booking that is over, from its rooms stayed in; its own while it is not. */
const ofStayed = (value: string, own: string): string =>
  `(CASE WHEN t.status = 'checked_out' THEN (SELECT ${value} FROM accommodation_booking_room s
    WHERE s.booking_id = t.id AND s.deleted_at IS NULL AND s.status = 'checked_out') ELSE ${own} END)`;
const HEAD_LEFT_ON = ofStayed(`MAX(${leftOn("s")})`, "t.departure_on");
const daysTo = (end: string, alias: string): string =>
  `CAST(julianday(${end}) - julianday(${alias}.arrival_on) AS INTEGER)`;
/** The nights of a room as they are shown: those stayed once its guests have left. */
const shownNights = (row: BookingRoomRow): NightAmount[] => {
  const nights = JSON.parse(row.nights_json) as NightAmount[];
  return row.status === "checked_out" && row.posted_until !== null
    ? nights.filter(({ on }) => on < (row.posted_until as string))
    : nights;
};
/** Whether a booking still to come has a room without its number. */
const ROOM_MISSING = `EXISTS (SELECT 1 FROM accommodation_booking_room r WHERE r.booking_id = t.id
  AND r.deleted_at IS NULL AND r.status = 'active' AND r.room_id IS NULL)`;
const OVERBOOKED = `EXISTS (SELECT 1 FROM accommodation_booking_room r WHERE r.booking_id = t.id
  AND r.deleted_at IS NULL AND r.status IN ('active','in_house') AND r.overbook_reason <> '')`;
const whether =
  (clause: string) =>
  (value: unknown): { sql: string; params: [] } => ({
    sql: value === true ? clause : `NOT ${clause}`,
    params: [],
  });
const oneOf =
  (sql: () => string) =>
  (value: unknown): { sql: string; params: string[] } => ({
    sql: `${sql()} IN (${(value as string[]).map(() => "?").join(",")})`,
    params: value as string[],
  });
/** The bookings with the word in their own text, or a room of theirs in its number. */
const BOOKING_SEARCH = [inText("t.search"), bookedRoomHas("t.id")];

/** The fields of the record that belong to its room: changed on the booking's page. */
const ROOM_FIELDS = [
  "arrival_on",
  "departure_on",
  "room_type",
  "room",
  "adults",
  "board",
] as const;

/** The rows of a list, each with the money of its booking, read for the whole page at once. */
const withMoney =
  (
    { moneyOf }: Folios,
    bookingOf: (row: RecordServiceRow) => string,
    shown: (money: BookingMoney) => Readonly<Record<string, number | null>>
  ) =>
  <Row extends RecordServiceRow>(rows: readonly Row[]): Row[] => {
    const money = moneyOf(rows.map(bookingOf));
    return rows.map((row) => ({
      ...row,
      ...shown(money.get(bookingOf(row)) as BookingMoney),
    }));
  };
/** The same over a record's list and its card. */
const moneyView = <View extends Pick<RecordService, "get" | "list">>(
  view: View,
  add: ReturnType<typeof withMoney>
): Pick<RecordService, "get" | "list"> => ({
  list: (query) => {
    const page = view.list(query);
    return { ...page, rows: add(page.rows) };
  },
  get: (id) => {
    const row = view.get(id);
    return row === null ? null : (add([row])[0] as RecordServiceRow);
  },
});

const bookingRecord = (
  world: AccommodationWorld,
  bookings: Bookings,
  folios: Folios
): RecordService => {
  const { data, wallNow } = world;
  const text = searchIn(BOOKING_SEARCH);
  const state = (): string => stateSql("t", wallNow());
  const first = data.db.prepare(
    `SELECT room_type_id AS room_type, room_id AS room, adults, board_code AS board
     FROM accommodation_booking_room WHERE booking_id = ? AND deleted_at IS NULL
     ORDER BY arrival_on, created_at, id LIMIT 1`
  );
  const view = tableView(data, {
    table: ACCOMMODATION_TABLE.booking,
    read: ({ id: booking }) => first.get(booking) as RecordServiceRow,
    select: () => `t.code AS code, t.contact_name AS contact_name,
      NULLIF(t.phone_e164, '') AS phone, NULLIF(t.email, '') AS email, t.account_id AS guest,
      t.arrival_on AS arrival_on, ${HEAD_LEFT_ON} AS departure_on, t.channel AS channel,
      t.contract_id AS contract, (SELECT ${contractTitle("c")} FROM accommodation_agency_contract c
        ${AGENCY_NAME} WHERE c.id = t.contract_id) AS contract_title,
      (SELECT s.name FROM accommodation_channel s WHERE s.id = t.channel_id) AS channel_name,
      NULLIF(t.voucher_no, '') AS voucher_no, NULLIF(t.segment, '') AS segment,
      NULLIF(t.group_name, '') AS group_name, t.option_until AS option_until,
      NULLIF(t.note, '') AS note, ${state()} AS state, ${daysTo(HEAD_LEFT_ON, "t")} AS nights,
      t.room_count AS room_count, ${roomsOfBooking("t.id")} AS room_codes, ${ofStayed(`SUM(${stayedTotal("s")})`, "t.total")} AS total,
      t.discount_rate AS discount_rate, t.contact_name || ' · ' || t.code AS title,
      NULLIF(t.cancel_reason, '') AS cancel_reason, t.cancelled_on AS cancelled_on,
      ${ROOM_MISSING} AS is_room_missing, ${OVERBOOKED} AS is_overbooked`,
    booleans: ["is_room_missing", "is_overbooked"],
    name: "t.arrival_on",
    sorts: { code: "t.code", departure_on: "t.departure_on" },
    filters: {
      ...text.filter,
      state: oneOf(state),
      arrival: between("t.arrival_on"),
      channel: "t.channel",
      "room-missing": whether(ROOM_MISSING),
      overbooked: whether(OVERBOOKED),
      guest: "t.account_id",
      contract: "t.contract_id",
    },
  });
  return {
    ...view,
    ...moneyView(
      { ...view, list: text.list(view.list) },
      withMoney(
        folios,
        ({ id: booking }) => booking,
        ({ amount: all, discount: off, left, paid }) => ({
          amount: all,
          paid,
          left,
          // No discount is an empty box, not a nought.
          discount: off === 0 ? null : off,
        })
      )
    ),
    save: ({ id: booking, values, version: seen }, previous) => {
      const value = <T>(field: string): T =>
        ((Object.hasOwn(values, field) ? values[field] : previous?.[field]) ??
          null) as T;
      const head: BookingHead = {
        contactName: value("contact_name"),
        phone: value<string | null>("phone") ?? "",
        email: value<string | null>("email") ?? "",
        guest: value("guest"),
        contract: value("contract"),
        channel: value("channel"),
        voucherNo: value<string | null>("voucher_no") ?? "",
        groupName: value<string | null>("group_name") ?? "",
        optionUntil: value("option_until"),
        note: value<string | null>("note") ?? "",
      };
      if (booking === null || previous === null) {
        const price = value<number | null>("price");
        return bookings.create(head, [
          {
            roomType: value("room_type"),
            room: value("room"),
            arrivalOn: value("arrival_on"),
            departureOn: value("departure_on"),
            adults: value("adults"),
            childAges: [],
            board: value("board"),
            manual: price === null ? null : { total: price, reason: "" },
            overbookReason: "",
          },
        ]);
      }
      const changed = ROOM_FIELDS.find(
        (field) => value(field) !== (previous[field] ?? null)
      );
      if (changed !== undefined)
        throw accommodationError(
          "INVALID",
          "Oda ve tarih, rezervasyonun Odalar bölümünden değişir.",
          changed
        );
      bookings.update(booking, seen as number, {
        account_id: head.guest,
        contact_name: head.contactName,
        phone_e164: head.phone,
        email: head.email,
        voucher_no: head.voucherNo,
        // An agency's booking came from the agency.
        channel: head.contract === null ? head.channel : "agency",
        group_name: head.groupName,
        // Only an option has an end.
        ...(bookings.need(booking).status === "option" &&
        head.optionUntil !== null
          ? { option_until: head.optionUntil }
          : {}),
        note: head.note,
      });
      if (head.contract !== (previous["contract"] ?? null))
        bookings.sellBy(booking, head.contract);
      return booking;
    },
    remove: ({ id: booking, version: seen }) => {
      if (
        bookings
          .rowsOf(booking)
          .some(
            ({ status }) => status === "in_house" || status === "checked_out"
          )
      )
        throw accommodationError(
          "CONFLICT",
          "Konaklaması olan rezervasyon silinmez."
        );
      if (bookings.need(booking).has_folio === 1)
        throw accommodationError(
          "CONFLICT",
          "Hesabı açılmış rezervasyon silinmez; iptal edin."
        );
      bookings.remove(booking, seen);
    },
  };
};

const bookingRoomRecord = (
  { data }: AccommodationWorld,
  folios: Folios
): RecordService => {
  const text = searchIn([bookingHas("t.booking_id"), roomHas("t.room_id")]);
  const view = tableView(data, {
    table: ACCOMMODATION_TABLE.booking_room,
    joins: `JOIN accommodation_booking b ON b.id = t.booking_id
      JOIN accommodation_room_type y ON y.id = t.room_type_id
      LEFT JOIN accommodation_room m ON m.id = t.room_id`,
    select: `t.booking_id AS booking, b.code AS code, b.contact_name AS contact_name,
      NULLIF(b.phone_e164, '') AS phone, t.room_id AS room, ${roomTitle("m")} AS room_title,
      t.room_type_id AS room_type, y.name AS type_name, t.arrival_on AS arrival_on,
      ${leftOn("t")} AS departure_on, ${daysTo(leftOn("t"), "t")} AS nights, t.adults AS adults,
      json_array_length(t.child_ages_json) AS children, t.board_code AS board, t.status AS state,
      b.status = 'option' AS is_option, ${stayedTotal("t")} AS total,
      (SELECT s.id FROM accommodation_stay s WHERE s.booking_room_id = t.id AND s.left_on IS NULL
        AND s.deleted_at IS NULL) AS stay`,
    booleans: ["is_option"],
    name: "t.arrival_on",
    sorts: { departure_on: "t.departure_on" },
    filters: {
      ...text.filter,
      state: "t.status",
      arrival: between("t.arrival_on"),
      departure: between("t.departure_on"),
      "room-type": "t.room_type_id",
    },
  });
  const final = (): never => {
    throw accommodationError(
      "WRONG_STATUS",
      "Oda, rezervasyonun kendi işlemleriyle değişir."
    );
  };
  return {
    ...view,
    ...moneyView(
      { ...view, list: text.list(view.list) },
      withMoney(
        folios,
        ({ booking }) => booking as string,
        ({ guestLeft }) => ({ left: guestLeft })
      )
    ),
    save: final,
    remove: final,
  };
};

const roomRequest = z.object({
  ...stayDays,
  ...party,
  roomType: id,
  room: id.nullable().default(null),
  board,
  manual: z.object({ total: kurus, reason }).nullable().default(null),
  overbookReason: z.string().trim().max(300).default(""),
});
const bookedRoom = roomRequest.superRefine(isStay);
const head = z.object({
  contactName: z.string().trim().min(1, "Adını yazın.").max(120),
  phone: phone.default(""),
  email: z.string().trim().max(200).default(""),
  guest: id.nullable().default(null),
  contract: id.nullable().default(null),
  channel: z.enum(
    ["phone", "walk_in", "message", "agency", "online", "other"],
    { error: "Nereden geldiğini seçin." }
  ),
  voucherNo: z.string().trim().max(40).default(""),
  groupName: z.string().trim().max(80).default(""),
  optionUntil: z
    .string()
    .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/, "Gün ve saati yazın.")
    .nullable()
    .default(null),
  note: z.string().trim().max(1_000).default(""),
});
const change = roomRequest.extend({ bookingRoom: id, version });

const newBooking = head.extend({
  rooms: z.array(bookedRoom).min(1, "En az bir oda seçin.").max(100),
});

/** `bookings`: a booking from the first call to its end, and the rooms it is given. */
const bookingsModule = (
  world: AccommodationWorld,
  bookings: Bookings,
  {
    folios,
    invoicing,
    payments,
    returns,
  }: {
    readonly folios: Folios;
    readonly invoicing: Invoicing;
    readonly payments: Payments;
    readonly returns: Returns;
  }
): OperationTable => {
  const { bridge, clock, data, house, operations, setting } = world;

  const needActive = (bookingRoom: string): BookingRoomRow => {
    const row = bookings.needRoom(bookingRoom);
    if (row.status !== "active")
      throw accommodationError(
        "WRONG_STATUS",
        "Bu oda için giriş yapılmış ya da rezervasyon kapanmış."
      );
    return row;
  };
  const planned = ({
    bookingRoom,
    version: seen,
    ...request
  }: z.infer<typeof change>) => {
    const row = bookings.needRoom(bookingRoom);
    if (row.status !== "active" && row.status !== "in_house")
      throw accommodationError("WRONG_STATUS", "Bu oda kapanmış.");
    if (row.version !== seen)
      throw accommodationError(
        "CONFLICT",
        "Rezervasyon bu arada değişti; sayfayı yenileyip yeniden deneyin."
      );
    if (row.status === "in_house") {
      if (
        request.arrivalOn !== row.arrival_on ||
        request.room !== row.room_id ||
        request.roomType !== row.room_type_id
      )
        throw accommodationError(
          "WRONG_STATUS",
          "Misafir içeride: yalnız çıkış günü, kişi sayısı ve pansiyon tipi değişir; oda için “Oda değiştir”i kullanın."
        );
      if (request.departureOn < clock.today())
        throw accommodationError(
          "INVALID",
          "Çıkış bugünden önce olamaz.",
          "departureOn"
        );
    }
    return { row, patch: bookings.planChange(row, request) };
  };
  /** Bookings whose first night is a day, or earlier without a word, waiting for a room. */
  const waitingOn = (
    on: string
  ): (StayDays & { id: string; typeId: string })[] =>
    data.db
      .prepare(
        `SELECT id, room_type_id AS typeId, arrival_on AS arrivalOn, departure_on AS departureOn
         FROM accommodation_booking_room WHERE deleted_at IS NULL AND status = 'active'
           AND room_id IS NULL AND arrival_on <= ?1 AND departure_on > ?1
         ORDER BY arrival_on, id`
      )
      .all(on) as (StayDays & { id: string; typeId: string })[];
  /** What the house's own rule keeps of a booking given up today, and what was paid of it. */
  const feeOf = (booking: string) => ({
    fee: folios.afterDiscount(
      booking,
      cancelFee(
        setting<CancelRule | null>("bookings.cancelRule"),
        bookings
          .rowsOf(booking)
          .filter(({ status }) => status === "active")
          .map((row) => ({
            arrivalOn: row.arrival_on,
            nights: folios.billed(row),
          })),
        clock.today()
      )
    ),
    paid: folios.ofBooking(booking).reduce((sum, folio) => sum + folio.paid, 0),
  });
  /** Whether a room's one stay began today. */
  const isEntryOfToday = (bookingRoom: string): boolean => {
    const { many, since } = data.db
      .prepare(
        `SELECT COUNT(*) AS many, MIN(entered_on) AS since FROM accommodation_stay
         WHERE booking_room_id = ? AND deleted_at IS NULL`
      )
      .get(bookingRoom) as { many: number; since: string };
    return many === 1 && since === clock.today();
  };
  const taxOf = (nights: readonly NightAmount[]): number =>
    withLodgingTax(
      nights,
      setting<readonly LodgingTaxRate[]>("folio.lodgingTax")
    ).tax;

  return {
    ...bridge(BOOKING, bookingRecord(world, bookings, folios)),
    ...bridge(BOOKING_ROOM, bookingRoomRecord(world, folios)),
    ...operationTable(operations, "bookings", {
      "bookings.create": operation({
        input: newBooking,
        undo: "Rezervasyon açıldı",
        run: ({ rooms, ...input }) => {
          const booking = bookings.create(input, rooms);
          return world.record(BOOKING.id).get(booking);
        },
      }),
      // With its deposit: both are written or neither is. Money goes back by its own receipt, so
      // the booking is not on the undo list.
      "bookings.createWithDeposit": operation({
        input: newBooking.extend({
          deposit: z.object({ amount, method }),
          accept,
        }),
        write: true,
        run: ({ rooms, deposit, accept: yes, ...input }) => {
          const booking = bookings.create(input, rooms);
          try {
            const paper = payments.collect(
              folios.ensure(booking).id,
              deposit.amount,
              deposit.method,
              yes
            );
            return { ...world.record(BOOKING.id).get(booking), paper };
          } catch (error) {
            if (!(error instanceof EngineError)) throw error;
            throw new EngineError(error.message, error.code, {
              fields: error.fields.map(({ field, message }) => ({
                field: `deposit.${field}`,
                message,
              })),
              details: error.details,
            });
          }
        },
      }),
      "bookings.detail": operation({
        input: z.object({ booking: id }),
        run: ({ booking }) => {
          const row = world.record(BOOKING.id).get(booking);
          if (row === null)
            throw accommodationError("NOT_FOUND", "Rezervasyon bulunamadı.");
          const lodgingTax = bookings
            .rowsOf(booking)
            .filter(
              ({ status }) => status !== "cancelled" && status !== "no_show"
            )
            .reduce((sum, each) => sum + taxOf(shownNights(each)), 0);
          const isAgencyPaid = folios.isAgencyPaid(booking);
          const given = discountOf(bookings.need(booking));
          return {
            booking: row,
            /** The discount of the whole booking as it was given; null: none. */
            discount: given,
            /** What it takes off the rooms with their tax. */
            roomsDiscount: isAgencyPaid
              ? 0
              : discountOn(given, (row["total"] as number) + lodgingTax),
            /** The day its price is of: a contract's early booking discount goes by it. */
            bookedOn: world
              .wallTime(bookings.need(booking).booked_at)
              .slice(0, 10),
            /** The rooms are on the agency's account, not on the guest's. */
            isAgencyPaid,
            /** What the guest has paid on the booking's accounts. */
            paid: folios
              .ofBooking(booking)
              .filter(({ kind }) => kind === "guest")
              .reduce((sum, account) => sum + account.paid, 0),
            /** The lodging tax of the rooms that stand, which is added to their price. */
            lodgingTax,
            rooms: bookings.rowsOf(booking).map((each) => ({
              ...(world.record(BOOKING_ROOM.id).get(each.id) as object),
              boardLabel: boardLabel(each.board_code),
              childAges: JSON.parse(each.child_ages_json) as number[],
              nightly: shownNights(each),
              manualReason: each.manual_reason,
              overbookReason: each.overbook_reason,
              /** Its check-out can be taken back. */
              canReturn: returns.isOpen(each),
              /** Its check-in was today and can be taken back. */
              canUndoEntry:
                each.status === "in_house" &&
                isEntryOfToday(each.id) &&
                !world.days.isClosed(each.arrival_on),
              guests: data.db
                .prepare(
                  `SELECT g.id AS id, g.first_name || ' ' || g.last_name AS name, s.id AS stay,
                     s.entered_on AS enteredOn, s.left_on AS leftOn, ${roomTitle("m")} AS room
                   FROM accommodation_stay_guest g JOIN accommodation_stay s ON s.id = g.stay_id
                   JOIN accommodation_room m ON m.id = s.room_id
                   WHERE s.booking_room_id = ? AND s.deleted_at IS NULL AND g.deleted_at IS NULL
                   ORDER BY s.entered_on, s.created_at, g.is_primary DESC, g.id`
                )
                .all(each.id),
            })),
          };
        },
      }),
      "bookings.confirm": operation({
        input: z.object({ booking: id }),
        undo: "Rezervasyon kesinleşti",
        run: ({ booking }) => {
          const {
            account_id: guest,
            status,
            version: seen,
          } = bookings.need(booking);
          if (status !== "option")
            throw accommodationError(
              "WRONG_STATUS",
              "Yalnız opsiyonlu rezervasyon kesinleştirilir."
            );
          if (
            guest !== null &&
            world.record(GUEST.id).get(guest)?.["deposit_required"] === true &&
            feeOf(booking).paid <= 0
          )
            throw accommodationError(
              "BLOCKED",
              "Bu misafirden kapora istenir; önce kaporayı alın.",
              undefined,
              { reason: "depositRequired" }
            );
          bookings.update(booking, seen, { status: "confirmed" });
        },
      }),
      "bookings.roomAdd": operation({
        input: z.object({ booking: id, room: bookedRoom }),
        undo: "Rezervasyona oda eklendi",
        run: ({ booking, room }) => {
          const { status } = bookings.need(booking);
          if (!["option", "confirmed", "in_house"].includes(status))
            throw accommodationError(
              "WRONG_STATUS",
              "Kapanan rezervasyona oda eklenmez."
            );
          const added = bookings.addRoom(booking, room);
          bookings.settle(booking);
          return { id: added };
        },
      }),
      "bookings.assignRoom": operation({
        input: z.object({ bookingRoom: id, room: id }),
        undo: "Oda atandı",
        run: ({ bookingRoom, room }) => {
          const row = needActive(bookingRoom);
          bookings.updateRoom(
            row,
            bookings.planChange(row, { ...bookings.requestOf(row), room })
          );
        },
      }),
      "bookings.autoAssign.preview": operation({
        input: z.object({ day }),
        run: ({ day: on }) => {
          const waiting = waitingOn(on);
          const last = waiting
            .map(({ departureOn }) => departureOn)
            .sort()
            .at(-1);
          const found = new Map(
            last === undefined
              ? []
              : assignRooms(
                  waiting,
                  house.planOf({
                    arrivalOn: waiting
                      .map(({ arrivalOn }) => arrivalOn)
                      .sort()[0] as string,
                    departureOn: last,
                  })
                ).map(({ id: row, roomId }) => [row, roomId])
          );
          return waiting.map(({ id: row }) => {
            const shown = world
              .record(BOOKING_ROOM.id)
              .get(row) as RecordServiceRow;
            const room = found.get(row) ?? null;
            return {
              bookingRoom: row,
              name: shown["contact_name"] as string,
              type: shown["type_name"] as string,
              arrivalOn: shown["arrival_on"] as string,
              departureOn: shown["departure_on"] as string,
              room,
              /** The room found; null: none is free for all the nights. */
              roomTitle:
                room === null
                  ? null
                  : (world.record(ROOM.id).get(room)?.["title"] as string),
            };
          });
        },
      }),
      "bookings.autoAssign": operation({
        input: z.object({
          rooms: z
            .array(z.object({ bookingRoom: id, room: id }))
            .min(1, "Atanacak oda yok."),
        }),
        undo: "Odalar atandı",
        run: ({ rooms }) => {
          for (const { bookingRoom, room } of rooms) {
            const row = needActive(bookingRoom);
            bookings.updateRoom(
              row,
              bookings.planChange(row, { ...bookings.requestOf(row), room })
            );
          }
          return { assigned: rooms.length };
        },
      }),
      "bookings.changeRoom.preview": operation({
        input: change.superRefine(isStay),
        run: (input) => {
          const { row, patch } = planned(input);
          return {
            before: { nights: nightCount(input), total: row.total },
            after: {
              total: patch["total"] as number,
              nightly: JSON.parse(
                patch["nights_json"] as string
              ) as NightAmount[],
            },
            difference: (patch["total"] as number) - row.total,
          };
        },
      }),
      "bookings.changeRoom": operation({
        input: change.superRefine(isStay),
        undo: "Rezervasyonun odası değişti",
        run: (input) => {
          const { row, patch } = planned(input);
          bookings.updateRoom(row, patch);
          bookings.settle(row.booking_id);
        },
      }),
      "bookings.cancelRoom": operation({
        input: z.object({ bookingRoom: id, reason }),
        undo: "Rezervasyondan oda çıkarıldı",
        run: ({ bookingRoom, reason: why }) => {
          const row = needActive(bookingRoom);
          bookings.updateRoom(row, { status: "cancelled" });
          bookings.settle(row.booking_id, why);
        },
      }),
      "bookings.cancel.preview": operation({
        input: z.object({ booking: id }),
        run: ({ booking }) => {
          bookings.need(booking);
          return feeOf(booking);
        },
      }),
      // What is kept goes on the account: a ledger's row, so it is corrected there, not undone.
      "bookings.cancelWithFee": operation({
        input: z.object({
          booking: id,
          reason: z.string().trim().max(300).default(""),
          isNoShow: z.boolean().default(false),
          /** What the house keeps; 0: nothing. */
          fee: kurus,
          /** The money that is left over was given back; false: it stays on the account. */
          isGivenBack: z.boolean().default(false),
          accept,
        }),
        write: true,
        run: ({
          booking,
          reason: why,
          isNoShow,
          fee,
          isGivenBack,
          accept: yes,
        }) => {
          bookings.end(
            booking,
            isNoShow ? "no_show" : "cancelled",
            isNoShow ? "Gelmedi" : why
          );
          // It is of the room's price: who pays the rooms pays it.
          if (fee > 0)
            folios.write(folios.roomsOf(booking).id, [
              {
                kind: "fee",
                about: "fee",
                description: isNoShow ? "Gelmedi kesintisi" : "İptal kesintisi",
                amount: fee,
              },
            ]);
          return {
            papers: isGivenBack ? payments.giveBack(booking, why, yes) : [],
          };
        },
      }),
      // "İptal" or "Gelmedi" pressed by mistake, or a guest who came after all: the rooms come
      // again and what was kept is taken off. Money given back was given back.
      "bookings.reopen": operation({
        input: z.object({
          booking: id,
          /** One room given up of a booking that goes on; null: all that ended with it. */
          bookingRoom: id.nullable().default(null),
        }),
        write: true,
        run: ({ booking, bookingRoom }) => {
          const isOver = ["cancelled", "no_show"].includes(
            bookings.need(booking).status
          );
          const moved = bookings.reopen(booking, bookingRoom);
          if (isOver)
            for (const { id: folio } of folios.ofBooking(booking)) {
              const kept = folios
                .standing(folio)
                .filter(({ about }) => about === "fee");
              if (kept.length > 0 && folios.need(folio).status === "closed") {
                invoicing.dropDraft(folio);
                folios.reopen(folio);
              }
              for (const { id: line } of kept)
                folios.correct(line, "İptal geri alındı", 0);
            }
          return {
            /** Rooms whose number somebody else has now: they wait for another. */
            withoutRoom: moved.length,
          };
        },
      }),
      // The nights and the extras written already are put right on the account, so it is taken back
      // by giving the one before again.
      "bookings.discount": operation({
        input: z.object({ booking: id, discount }),
        write: true,
        run: ({ booking, discount: given }) => {
          const before = folios.discountBooking(booking, given);
          return { booking: world.record(BOOKING.id).get(booking), before };
        },
      }),
      "bookings.cancel": operation({
        input: z.object({ booking: id, reason }),
        undo: "Rezervasyon iptal edildi",
        run: ({ booking, reason: why }) => {
          bookings.end(booking, "cancelled", why);
        },
      }),
      "bookings.noShow": operation({
        input: z.object({ booking: id }),
        undo: "Gelmedi olarak işaretlendi",
        run: ({ booking }) => {
          bookings.end(booking, "no_show", "Gelmedi");
        },
      }),
    }),
  };
};

export { bookingsModule, nightsSql, stateSql };
