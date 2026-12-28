import { uniqueKey } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import { createSequences, createStore } from "@handijitcom/data/sqlite";
import {
  accommodationError,
  freeByNight,
  nightCount,
  nightsOf,
  roomConflicts,
} from "@handijitcom/engine-accommodation";
import type {
  BoardCode,
  Party,
  StayDays,
} from "@handijitcom/engine-accommodation";

import { EngineError } from "@handijitcom/engine-kit";

import { allotmentLeft } from "./allotment";
import { contractForSale } from "./contracts";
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
  /** The agency's contract it is sold by; null: the house's own prices. */
  readonly contract: string | null;
  readonly channel: string;
  /** The sales channel whose list it was taken from, and what the list said; null: typed here. */
  readonly source?: {
    readonly channel: SalesChannel;
    readonly said: string;
  } | null;
  readonly voucherNo: string;
  readonly groupName: string;
  /** The wall time an option ends; null: a firm booking. */
  readonly optionUntil: string | null;
  readonly note: string;
};
/** A sales channel as a booking of its is sold. */
type SalesChannel = {
  readonly id: string;
  /** Who pays the rooms; null: the guest. */
  readonly account: string | null;
  readonly commission: number;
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
  readonly contract_id: string | null;
  readonly channel_id: string | null;
  readonly channel_said_json: string;
  readonly payer_id: string | null;
  readonly commission_pct: number;
  readonly booked_at: string;
  readonly has_folio: number;
  /** The discount of the whole booking: one of the two, or neither. */
  readonly discount_rate: number | null;
  readonly discount_amount: number | null;
};
/** What a booking's rooms are sold by. */
type Terms = {
  readonly contract: string | null;
  readonly bookedOn: string;
};

type Bookings = {
  readonly create: (head: BookingHead, rooms: readonly RoomRequest[]) => string;
  readonly update: (id: string, version: number, patch: Row) => void;
  readonly need: (id: string) => BookingRow;
  /** Sells the booking by another contract, or by none: its rooms are priced again. */
  readonly sellBy: (id: string, contract: string | null) => void;
  readonly rowsOf: (booking: string) => readonly BookingRoomRow[];
  readonly needRoom: (id: string) => BookingRoomRow;
  /** A room as it stands, as the request that would make it. */
  readonly requestOf: (row: BookingRoomRow) => RoomRequest;
  readonly addRoom: (booking: string, request: RoomRequest) => string;
  /** What a room would be after a change, checked and priced; writes nothing. */
  readonly planChange: (row: BookingRoomRow, request: RoomRequest) => Row;
  readonly updateRoom: (row: BookingRoomRow, patch: Row) => void;
  /**
   * The days, the nights and the price a room had before its guests came in: a check-in moves them
   * when they come late. Empty when the room was changed since.
   */
  readonly beforeEntry: (row: BookingRoomRow) => Row;
  /** Writes what a booking's rooms add up to on the booking itself. */
  readonly settle: (booking: string, reason?: string) => void;
  /** Gives up the rooms still to come. */
  readonly end: (
    booking: string,
    status: "cancelled" | "no_show",
    reason: string
  ) => void;
  /**
   * Takes back the end of a booking, or of the rooms named: those that ended with it come again.
   * Answers the rooms whose number was given to somebody else meanwhile.
   */
  readonly reopen: (
    booking: string,
    bookingRoom: string | null
  ) => readonly string[];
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

/** What a price or an end says when nobody wrote why. */
const AGREED_PRICE = "Anlaşılan tutar";
const NO_REASON = "Belirtilmedi";

/** What a check-in may change of a room beside its number. */
const ENTRY_COLUMNS: ReadonlySet<string> = new Set([
  "arrival_on",
  "departure_on",
  "nights_json",
  "total",
]);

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
    contract: string | null,
    except?: string,
    had: readonly string[] = []
  ): void => {
    const full = freeByNight(
      typeId,
      { ...days, contract, ...(except === undefined ? {} : { except }) },
      house.planOf(days)
    ).filter(({ free, on }) => free <= 0 && !had.includes(on));
    if (full.length > 0)
      throw accommodationError(
        "BLOCKED",
        `${typeOf(world, typeId)["name"] as string}: ${
          full.every(({ held }) => held > 0)
            ? "bu tarihlerde kalan odalar acentaların kontenjanında"
            : "bu tarihlerde boş oda yok"
        }. Yine de satacaksanız nedenini yazın.`,
        "overbookReason",
        { reason: "soldOut", nights: full.map(({ on }) => on) }
      );
  };
  /** Refuses a contract's booking on the nights its rooms of the type are sold. */
  const refuseOverAllotment = (
    contract: string,
    roomType: string,
    days: StayDays,
    except?: string,
    had: readonly string[] = []
  ): void => {
    const full = allotmentLeft(
      data.db,
      { contract, roomType },
      days,
      except
    ).filter(({ left, on }) => left <= 0 && !had.includes(on));
    if (full.length > 0)
      throw accommodationError(
        "BLOCKED",
        `${typeOf(world, roomType)["name"] as string}: acentanın bu tarihlerdeki kontenjanı dolu. Yine de satacaksanız nedenini yazın.`,
        "overbookReason",
        { reason: "allotment", nights: full.map(({ on }) => on) }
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
    { contract, bookedOn }: Terms,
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
    const had =
      previous === null
        ? []
        : nightsOf({
            arrivalOn: previous.arrival_on,
            departureOn: previous.departure_on,
          });
    if (nightCount(ahead) > 0) {
      if (overbookReason === "") {
        refuseSoldOut(
          takenType,
          ahead,
          contract,
          previous?.id,
          oldType === takenType ? had : []
        );
        if (contract !== null)
          refuseOverAllotment(
            contract,
            roomType,
            ahead,
            previous?.id,
            previous?.room_type_id === roomType ? had : []
          );
      }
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
              contract,
              bookedOn,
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
        manual === null
          ? isManual
            ? previous?.manual_reason
            : ""
          : manual.reason === ""
            ? AGREED_PRICE
            : manual.reason,
      overbook_reason:
        overbookReason === ""
          ? (previous?.overbook_reason ?? "")
          : overbookReason,
    };
  };

  const requestOf: Bookings["requestOf"] = (row) => ({
    roomType: row.room_type_id,
    room: row.room_id,
    arrivalOn: row.arrival_on,
    departureOn: row.departure_on,
    adults: row.adults,
    childAges: JSON.parse(row.child_ages_json) as number[],
    board: row.board_code,
    manual: null,
    overbookReason: "",
  });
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
  const termsOf = ({ booked_at: at, contract_id: contract }: BookingRow) => ({
    contract,
    bookedOn: world.wallTime(at).slice(0, 10),
  });
  const addRoom: Bookings["addRoom"] = (booking, request) =>
    rooms.insert({
      booking_id: booking,
      status: "active",
      ...place(request, termsOf(need(booking))),
    })["id"] as string;
  /** What a booking keeps of the contract it is sold by. */
  const soldBy = (contract: string | null): Row => {
    if (contract === null)
      return { contract_id: null, payer_id: null, commission_pct: 0 };
    const { account, commission } = contractForSale(world, contract);
    return {
      contract_id: contract,
      payer_id: account,
      commission_pct: commission,
      channel: "agency",
    };
  };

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
      cancel_reason: isEnded ? reason || NO_REASON : "",
      cancelled_on: isEnded ? clock.today() : null,
    });
  };

  const end: Bookings["end"] = (booking, status, why) => {
    const rows = rowsOf(booking);
    if (rows.some((row) => row.status === "in_house"))
      throw accommodationError(
        "WRONG_STATUS",
        "Misafir içeride; önce çıkışını yapın."
      );
    const open = rows.filter((row) => row.status === "active");
    if (open.length === 0)
      throw accommodationError(
        "WRONG_STATUS",
        "Bu rezervasyon zaten kapanmış."
      );
    if (
      status === "no_show" &&
      open.some((row) => row.arrival_on > clock.today())
    )
      throw accommodationError(
        "INVALID",
        "Giriş günü gelmeden “Gelmedi” yazılmaz."
      );
    for (const row of open) rooms.update(row.id, row.version, { status });
    settle(booking, why);
  };

  type Ended = "cancelled" | "no_show";
  /** The last step that gave a row its state: when it was, and the state before it. */
  const turnOf = (
    table: string,
    rowId: string
  ): {
    readonly seq: number;
    readonly from: string;
    readonly changes: Readonly<Record<string, unknown>>;
  } | null => {
    const entry = data.journal
      .read({ table, rowId, limit: Number.MAX_SAFE_INTEGER })
      .findLast(
        ({ op, changes }) => op === "update" && Object.hasOwn(changes, "status")
      );
    return entry === undefined
      ? null
      : {
          seq: entry.seq,
          changes: entry.changes,
          from: (entry.changes["status"] as readonly string[])[0] as string,
        };
  };
  /** The rooms that ended with their booking, not one given up before it. */
  const endedWith = (
    booking: string,
    ended: readonly BookingRoomRow[]
  ): readonly BookingRoomRow[] => {
    const head = turnOf(ACCOMMODATION_TABLE.booking.name, booking);
    const turns = ended
      .map((row) => ({
        row,
        seq: turnOf(ACCOMMODATION_TABLE.booking_room.name, row.id)?.seq ?? 0,
      }))
      .sort((one, other) => other.seq - one.seq);
    // They were written one after the other, the booking right after the last of them.
    const together = turns.filter(
      ({ seq }, at) => head !== null && seq === head.seq - at - 1
    );
    return (together.length === 0 ? turns : together).map(({ row }) => row);
  };
  const beforeEntry: Bookings["beforeEntry"] = (row) => {
    const moved = Object.entries(
      turnOf(ACCOMMODATION_TABLE.booking_room.name, row.id)?.changes ?? {}
    ).filter(([column]) => ENTRY_COLUMNS.has(column)) as [
      string,
      readonly [string, string],
    ][];
    return moved.every(([column, [, now]]) => row[column] === now)
      ? Object.fromEntries(moved.map(([column, [before]]) => [column, before]))
      : {};
  };
  const reopen: Bookings["reopen"] = (booking, bookingRoom) => {
    const head = need(booking);
    const ended = rowsOf(booking).filter(({ status }) =>
      (["cancelled", "no_show"] satisfies Ended[] as string[]).includes(status)
    );
    const isOver = head.status === "cancelled" || head.status === "no_show";
    const rows =
      bookingRoom !== null
        ? ended.filter(({ id }) => id === bookingRoom)
        : isOver
          ? endedWith(booking, ended)
          : [];
    if (rows.length === 0)
      throw accommodationError(
        "WRONG_STATUS",
        "Yalnız iptal edilen ya da “Gelmedi” yazılan rezervasyon geri alınır."
      );
    const today = clock.today();
    const moved: string[] = [];
    for (const row of rows) {
      if (row.departure_on <= today)
        throw accommodationError(
          "WRONG_STATUS",
          "Çıkış günü geçmiş; yeni rezervasyon yazın."
        );
      const ahead = {
        arrivalOn: row.arrival_on < today ? today : row.arrival_on,
        departureOn: row.departure_on,
        except: row.id,
      };
      const plan = house.planOf(ahead);
      const isTaken =
        row.room_id !== null &&
        (roomConflicts(row.room_id, ahead, plan).length > 0 ||
          plan.rooms.find(({ id }) => id === row.room_id)?.isSellable !== true);
      const type =
        row.room_id === null || isTaken
          ? row.room_type_id
          : roomTypeOf(row.room_id, true);
      if (
        (isTaken && setting<string>("core.sellBy") === "room") ||
        freeByNight(type, { ...ahead, contract: head.contract_id }, plan).some(
          ({ free }) => free <= 0
        )
      )
        throw accommodationError(
          "CONFLICT",
          `${typeOf(world, type)["name"] as string}: bu tarihlerde boş oda kalmadı; başka oda için yeni rezervasyon yazın.`,
          undefined,
          { reason: "soldOut" }
        );
      if (isTaken) moved.push(row.id);
      rooms.update(row.id, row.version, {
        status: "active",
        ...(isTaken ? { room_id: null } : {}),
      });
    }
    if (
      isOver &&
      turnOf(ACCOMMODATION_TABLE.booking.name, booking)?.from === "option"
    )
      heads.update(booking, head.version, {
        status: "option",
        cancel_reason: "",
        cancelled_on: null,
      });
    settle(booking);
    return moved;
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
        ...soldBy(head.contract),
        ...(head.source
          ? {
              channel_id: head.source.channel.id,
              channel_said_json: head.source.said,
              payer_id: head.source.channel.account,
              commission_pct: head.source.channel.commission,
            }
          : {}),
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
    sellBy: (id, contract) => {
      const head = need(id);
      const all = rowsOf(id);
      if (head.channel_id !== null)
        throw accommodationError(
          "WRONG_STATUS",
          "Kanaldan gelen rezervasyon acenta kontratıyla satılmaz.",
          "contract"
        );
      if (
        head.has_folio === 1 ||
        !all.some(({ status }) => status === "active")
      )
        throw accommodationError(
          "WRONG_STATUS",
          "Hesabı açılmış rezervasyonun kontratı değişmez; oda ücretini kimin ödeyeceğini hesabından seçin.",
          "contract"
        );
      heads.update(id, head.version, soldBy(contract));
      const terms = termsOf(need(id));
      for (const row of all) {
        if (row.status !== "active") continue;
        const days = {
          arrivalOn: row.arrival_on,
          departureOn: row.departure_on,
        };
        if (
          contract !== null &&
          row.overbook_reason === "" &&
          allotmentLeft(
            data.db,
            { contract, roomType: row.room_type_id },
            days,
            row.id
          ).some(({ left }) => left <= 0)
        )
          throw accommodationError(
            "CONFLICT",
            "Bu kontratın o gecelerdeki kontenjanı dolu; önce kontratın kontenjanını artırın.",
            "contract",
            { reason: "allotment" }
          );
        // An agreed price stays; the others are read from the list anew.
        if (row.price_manual === 0)
          rooms.update(
            row.id,
            row.version,
            place(requestOf(row), terms, { ...row, nights_json: "[]" })
          );
      }
      settle(id);
    },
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
    requestOf,
    addRoom,
    planChange: (row, request) =>
      place(request, termsOf(need(row.booking_id)), row),
    updateRoom: (row, patch) => {
      rooms.update(row.id, row.version, patch);
    },
    beforeEntry,
    settle,
    end,
    reopen,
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
  SalesChannel,
};
export { createBookings, spread };
