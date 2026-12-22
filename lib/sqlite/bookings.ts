import { uniqueKey } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import { createSequences, createStore } from "@handijitcom/data/sqlite";
import {
  accommodationError,
  nightCount,
  nightsOf,
  roomConflicts,
  soldOutNights,
} from "@handijitcom/engine-accommodation";
import type {
  BoardCode,
  Party,
  StayDays,
} from "@handijitcom/engine-accommodation";

import { EngineError } from "@handijitcom/engine-kit";

import { refuseClosed } from "./days";
import { refuseTaken } from "./modules/rooms";
import { quoteStay, typeOf } from "./quote";
import { ACCOMMODATION_TABLE } from "./schema";
import type { AccommodationWorld } from "./world";

/** A room of a booking as it is asked for. */
type RoomRequest = StayDays &
  Party & {
    readonly roomType: string;
    readonly room: string | null;
    readonly board: BoardCode;
    /** A price agreed instead of the list's, and why. */
    readonly manual: { readonly total: number; readonly reason: string } | null;
    /** Why it is sold although the type is full; empty: it is not. */
    readonly overbookReason: string;
  };
type BookingHead = {
  readonly contactName: string;
  readonly phone: string;
  readonly email: string;
  readonly guest: string | null;
  readonly channel: string;
  readonly voucherNo: string;
  readonly segment: string;
  readonly groupName: string;
  /** The wall time an option ends; null: a firm booking. */
  readonly optionUntil: string | null;
  readonly note: string;
};
type NightAmount = { readonly on: string; readonly amount: number };
/** A booking's room as it is kept. */
type BookingRoomRow = Row & {
  readonly id: string;
  readonly version: number;
  readonly booking_id: string;
  readonly room_type_id: string;
  readonly room_id: string | null;
  readonly arrival_on: string;
  readonly departure_on: string;
  readonly adults: number;
  readonly child_ages_json: string;
  readonly board_code: BoardCode;
  readonly nights_json: string;
  readonly total: number;
  readonly price_manual: number;
  readonly manual_reason: string;
  readonly overbook_reason: string;
  readonly posted_until: string | null;
  readonly status: string;
};
type BookingRow = Row & {
  readonly id: string;
  readonly version: number;
  readonly status: string;
  readonly code: string;
  readonly account_id: string | null;
  readonly contact_name: string;
  readonly phone_e164: string;
  readonly cancel_reason: string;
  readonly has_folio: number;
};

type Bookings = {
  readonly create: (head: BookingHead, rooms: readonly RoomRequest[]) => string;
  readonly update: (id: string, version: number, patch: Row) => void;
  readonly need: (id: string) => BookingRow;
  readonly rowsOf: (booking: string) => readonly BookingRoomRow[];
  readonly needRoom: (id: string) => BookingRoomRow;
  /** A room as it stands, as the request that would make it. */
  readonly requestOf: (row: BookingRoomRow) => RoomRequest;
  readonly addRoom: (booking: string, request: RoomRequest) => string;
  /** What a room would be after a change, checked and priced; writes nothing. */
  readonly planChange: (row: BookingRoomRow, request: RoomRequest) => Row;
  readonly updateRoom: (row: BookingRoomRow, patch: Row) => void;
  /** Writes what a booking's rooms add up to on the booking itself. */
  readonly settle: (booking: string, reason?: string) => void;
  readonly remove: (booking: string, version: number) => void;
};

/** An agreed total over the nights, the last one with what does not divide. */
const spread = (nights: readonly string[], total: number): NightAmount[] => {
  const each = Math.floor(total / nights.length);
  return nights.map((on, index) => ({
    on,
    amount:
      index === nights.length - 1 ? total - each * (nights.length - 1) : each,
  }));
};
const sum = (nights: readonly NightAmount[]): number =>
  nights.reduce((total, { amount }) => total + amount, 0);

const LIVE = ["active", "in_house", "checked_out"];

/** The bookings and their rooms: the one place that writes the two tables (section 5.2). */
const createBookings = (world: AccommodationWorld): Bookings => {
  const { clock, data, days: houseDays, house, setting } = world;
  const heads = createStore(data, ACCOMMODATION_TABLE.booking);
  const rooms = createStore(data, ACCOMMODATION_TABLE.booking_room);
  const sequences = createSequences(data);

  /** Refuses a type that is full on the nights a room does not have yet, unless it says why. */
  const refuseSoldOut = (
    typeId: string,
    days: StayDays,
    { overbookReason }: Pick<RoomRequest, "overbookReason">,
    except?: string,
    held: readonly string[] = []
  ): void => {
    if (overbookReason !== "") return;
    const full = soldOutNights(
      typeId,
      { ...days, ...(except === undefined ? {} : { except }) },
      house.planOf(days)
    ).filter((night) => !held.includes(night));
    if (full.length > 0)
      throw accommodationError(
        "BLOCKED",
        `${typeOf(world, typeId)["name"] as string}: bu tarihlerde boş oda yok. Yine de satacaksanız nedenini yazın.`,
        "overbookReason",
        { reason: "soldOut", nights: full }
      );
  };

  /** The type a room is of; one not sold any more keeps only the guests it has. */
  const roomTypeOf = (room: string, isHeld: boolean): string => {
    const row = data.db
      .prepare(
        `SELECT room_type_id AS type, sellable FROM accommodation_room
         WHERE id = ? AND deleted_at IS NULL`
      )
      .get(room) as { type: string; sellable: number } | undefined;
    if (row === undefined)
      throw accommodationError("NOT_FOUND", "Oda bulunamadı.", "room");
    if (row.sellable === 0 && !isHeld)
      throw accommodationError("CONFLICT", "Bu oda satışa kapalı.", "room", {
        reason: "roomOff",
      });
    return row.type;
  };
  /** The room of a type that stands for one room sold by its name. */
  const onlyRoom = (typeId: string): string | null =>
    setting<string>("core.sellBy") === "room"
      ? ((
          data.db
            .prepare(
              "SELECT id FROM accommodation_room WHERE room_type_id = ? AND deleted_at IS NULL"
            )
            .get(typeId) as { id: string } | undefined
        )?.id ?? null)
      : null;

  /** A room request as its row; `previous` is the room being changed. */
  const place = (
    { manual, overbookReason, ...asked }: RoomRequest,
    previous: BookingRoomRow | null = null
  ): Row => {
    const { arrivalOn, departureOn, adults, childAges, board, roomType } =
      asked;
    const days = { arrivalOn, departureOn };
    const today = clock.today();
    const isIn = previous?.status === "in_house";
    const room = asked.room ?? onlyRoom(roomType);
    const takenType =
      room === null ? roomType : roomTypeOf(room, room === previous?.room_id);
    // The nights behind a guest in the house are over: only those ahead are looked at.
    const ahead = {
      arrivalOn: isIn && arrivalOn < today ? today : arrivalOn,
      departureOn,
    };
    const oldType =
      previous === null
        ? null
        : previous.room_id === null
          ? previous.room_type_id
          : roomTypeOf(previous.room_id, true);
    if (nightCount(ahead) > 0) {
      refuseSoldOut(
        takenType,
        ahead,
        { overbookReason },
        previous?.id,
        previous !== null && oldType === takenType
          ? nightsOf({
              arrivalOn: previous.arrival_on,
              departureOn: previous.departure_on,
            })
          : []
      );
      if (room !== null)
        refuseTaken(
          roomConflicts(
            room,
            {
              ...ahead,
              ...(previous === null ? {} : { except: previous.id }),
            },
            house.planOf(ahead)
          ),
          "room"
        );
    }
    const isSameSale =
      previous !== null &&
      previous.room_type_id === roomType &&
      previous.board_code === board &&
      previous.adults === adults &&
      previous.child_ages_json === JSON.stringify(childAges);
    // A night already agreed keeps its price: the guest was told it.
    const kept =
      previous === null
        ? []
        : (JSON.parse(previous.nights_json) as NightAmount[]).filter(
            ({ on }) =>
              on >= arrivalOn && on < departureOn && (isSameSale || on < today)
          );
    const nights = nightsOf(days);
    // A night no account has yet goes on none once its day is closed.
    const added = nights.find(
      (on) => !(previous !== null && on >= previous.arrival_on)
    );
    if (added !== undefined) refuseClosed(houseDays, added, "arrivalOn");
    // A night on the account is changed there: an agreed total is that of the others.
    const written = kept.filter(
      ({ on }) => on < (previous?.posted_until ?? "")
    );
    const isWritten = new Set(written.map(({ on }) => on));
    const agree = (total: number): NightAmount[] => {
      const open = nights.filter((on) => !isWritten.has(on));
      const rest = total - sum(written);
      if (open.length === 0 || rest < 0)
        throw accommodationError(
          "INVALID",
          "Geçen geceler hesaba yazıldı; onların tutarını hesaptan düzeltin.",
          "manual.total"
        );
      return [...written, ...spread(open, rest)];
    };
    const priced =
      manual !== null
        ? agree(manual.total)
        : kept.length === nights.length
          ? kept
          : quoteStay(world, {
              ...days,
              roomType,
              board,
              adults,
              childAges,
            }).nights.map(
              ({ on, amount }) =>
                kept.find((night) => night.on === on) ?? { on, amount }
            );
    const isManual =
      manual !== null || (isSameSale && previous.price_manual === 1);
    return {
      room_type_id: roomType,
      room_id: room,
      arrival_on: arrivalOn,
      departure_on: departureOn,
      adults,
      child_ages_json: JSON.stringify(childAges),
      board_code: board,
      nights_json: JSON.stringify(priced),
      total: sum(priced),
      price_manual: isManual,
      manual_reason:
        manual?.reason ?? (isManual ? previous?.manual_reason : ""),
      overbook_reason:
        overbookReason === ""
          ? (previous?.overbook_reason ?? "")
          : overbookReason,
    };
  };

  const rowsOf: Bookings["rowsOf"] = (booking) =>
    rooms.list({
      where: "booking_id = ?",
      params: [booking],
      orderBy: "arrival_on, created_at, id",
    }) as BookingRoomRow[];
  const need: Bookings["need"] = (id) => {
    const row = heads.get(id) as BookingRow | null | undefined;
    if (row === null || row === undefined || row["deleted_at"] !== null)
      throw accommodationError("NOT_FOUND", "Rezervasyon bulunamadı.");
    return row;
  };
  const addRoom: Bookings["addRoom"] = (booking, request) =>
    rooms.insert({ booking_id: booking, status: "active", ...place(request) })[
      "id"
    ] as string;

  const settle: Bookings["settle"] = (booking, reason) => {
    const head = need(booking);
    const all = rowsOf(booking);
    const live = all.filter(({ status }) => LIVE.includes(status));
    const told = live.length > 0 ? live : all;
    const has = (status: string): boolean =>
      told.some((row) => row.status === status);
    const status = has("in_house")
      ? "in_house"
      : has("active")
        ? head.status === "option"
          ? "option"
          : "confirmed"
        : has("checked_out")
          ? "checked_out"
          : has("no_show")
            ? "no_show"
            : "cancelled";
    const isEnded = status === "cancelled" || status === "no_show";
    heads.update(booking, head.version, {
      status,
      arrival_on: told.map((row) => row.arrival_on).sort()[0],
      departure_on: told
        .map((row) => row.departure_on)
        .sort()
        .at(-1),
      room_count: told.length,
      total: told.reduce((total, row) => total + row.total, 0),
      cancel_reason: isEnded ? reason : "",
      cancelled_on: isEnded ? clock.today() : null,
    });
  };

  return {
    create: (head, requests) => {
      const [first] = requests as readonly [RoomRequest];
      const code = sequences.next("accommodation.booking", {
        prefix: "RZ-",
        width: 6,
      }).text;
      const booking = heads.insert({
        code,
        code_key: uniqueKey(code),
        status: head.optionUntil === null ? "confirmed" : "option",
        account_id: head.guest,
        contact_name: head.contactName,
        phone_e164: head.phone,
        email: head.email,
        voucher_no: head.voucherNo,
        channel: head.channel,
        segment: head.segment,
        group_name: head.groupName,
        option_until: head.optionUntil,
        booked_at: new Date(clock.now()).toISOString(),
        note: head.note,
        arrival_on: first.arrivalOn,
        departure_on: first.departureOn,
      })["id"] as string;
      requests.forEach((request, index) => {
        try {
          addRoom(booking, request);
        } catch (error) {
          throw atRoom(error, index);
        }
      });
      settle(booking);
      return booking;
    },
    update: (id, version, patch) => {
      heads.update(id, version, patch);
    },
    need,
    rowsOf,
    needRoom: (id) => {
      const row = rooms.get(id) as BookingRoomRow | null | undefined;
      if (row === null || row === undefined || row["deleted_at"] !== null)
        throw accommodationError(
          "NOT_FOUND",
          "Rezervasyonun odası bulunamadı."
        );
      return row;
    },
    requestOf: (row) => ({
      roomType: row.room_type_id,
      room: row.room_id,
      arrivalOn: row.arrival_on,
      departureOn: row.departure_on,
      adults: row.adults,
      childAges: JSON.parse(row.child_ages_json) as number[],
      board: row.board_code,
      manual: null,
      overbookReason: "",
    }),
    addRoom,
    planChange: (row, request) => place(request, row),
    updateRoom: (row, patch) => {
      rooms.update(row.id, row.version, patch);
    },
    settle,
    remove: (booking, version) => {
      for (const row of rowsOf(booking)) rooms.remove(row.id, row.version);
      heads.remove(booking, version);
    },
  };
};

/** A refusal about one of several rooms, on that room's own fields. */
const atRoom = (error: unknown, index: number): unknown => {
  if (error instanceof EngineError)
    return new EngineError(error.message, error.code, {
      fields: error.fields.map(({ field, message }) => ({
        field: `rooms.${String(index)}.${field}`,
        message,
      })),
      details: { ...error.details, room: index },
    });
  return error;
};

export type {
  BookingHead,
  BookingRoomRow,
  BookingRow,
  Bookings,
  NightAmount,
  RoomRequest,
};
export { createBookings, spread };
