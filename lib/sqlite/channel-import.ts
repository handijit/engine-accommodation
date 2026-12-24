import type { Row, WireCell } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import {
  accommodationError,
  readChannelList,
} from "@handijitcom/engine-accommodation";
import type {
  BoardCode,
  ChannelField,
  ChannelRowKind,
  ListedBooking,
  ListedRoom,
} from "@handijitcom/engine-accommodation";
import { EngineError } from "@handijitcom/engine-kit";
import { foldTurkish } from "@handijitcom/tr";

import type {
  BookingRoomRow,
  BookingRow,
  Bookings,
  RoomRequest,
  SalesChannel,
} from "./bookings";
import { typeOf } from "./quote";
import { refusalOf } from "./refusal";
import { ACCOMMODATION_TABLE } from "./schema";
import type { AccommodationWorld } from "./world";

/** A channel's list as it is asked about. */
type ListInput = {
  readonly channel: string;
  readonly fileName: string;
  readonly rows: readonly (readonly WireCell[])[];
  readonly mapping: Readonly<Partial<Record<ChannelField, number>>>;
  readonly types: Readonly<Record<string, string>>;
  /** What the rooms are sold with: a list seldom says it. */
  readonly board: BoardCode;
};
type Stay = {
  readonly arrivalOn: string;
  readonly departureOn: string;
  readonly rooms: string;
  readonly total: number | null;
};
/** A booking of the list, and what taking it would do. */
type ListedRow = Stay & {
  readonly reference: string;
  readonly name: string;
  readonly kind: ChannelRowKind;
  /** The program's booking it is; null: none yet. */
  readonly booking: string | null;
  /** The booking as it stands, where the list says another thing. */
  readonly before: Stay | null;
  readonly why: string | null;
  readonly canPick: boolean;
};
type Preview = {
  /** Every room the list names, with the type behind it; null: not known yet. */
  readonly roomNames: readonly {
    readonly name: string;
    readonly roomType: string | null;
  }[];
  readonly rows: readonly ListedRow[];
};
type Taken = {
  readonly opened: number;
  readonly changed: number;
  readonly cancelled: number;
};

type ChannelImport = {
  /** What taking the list would do; writes nothing. */
  readonly preview: (input: ListInput) => Preview;
  readonly commit: (
    input: ListInput & {
      readonly picked: readonly string[];
      readonly overbookReason: string;
    }
  ) => Taken;
};

/** What the list says of a booking, kept with it: the same words again change nothing. */
type Said = Pick<ListedBooking, "rooms" | "isCancelled">;
type Known = {
  readonly head: BookingRow;
  readonly live: readonly BookingRoomRow[];
  readonly said: Said | null;
};

const PRICE_REASON = "Kanalın fiyatı";
const CANCEL_REASON = "Kanalda iptal edildi";
/** Any reason at all: whether a full type could be sold with one. */
const TRIAL_REASON = "Deneme";
const ASK = " Yine de satacaksanız nedenini yazın.";
const RANK: Readonly<Record<ChannelRowKind, number>> = {
  conflict: 0,
  issue: 1,
  new: 2,
  changed: 3,
  cancelled: 4,
  same: 5,
  past: 6,
};

/** The taking of a sales channel's list: its bookings opened, changed and given up. */
const createChannelImport = (
  world: AccommodationWorld,
  bookings: Bookings
): ChannelImport => {
  const { clock, data, operations } = world;
  const channels = createStore(data, ACCOMMODATION_TABLE.channel);
  const imports = createStore(data, ACCOMMODATION_TABLE.channel_import);

  const needChannel = (id: string) => {
    const row = channels.get(id) as Row | null | undefined;
    if (row === null || row === undefined || row["deleted_at"] !== null)
      throw accommodationError("NOT_FOUND", "Kanal bulunamadı.", "channel");
    return {
      id,
      version: row["version"] as number,
      account: row["account_id"] as string | null,
      commission: row["commission_pct"] as number,
      types: JSON.parse(row["room_type_map_json"] as string) as Record<
        string,
        string
      >,
    };
  };

  /** The types behind the channel's room names: as told now, as learned, or called the same. */
  const typesOf = (
    listed: readonly ListedBooking[],
    learned: Readonly<Record<string, string>>,
    told: Readonly<Record<string, string>>
  ): ReadonlyMap<string, string | null> => {
    const live = data.db
      .prepare(
        "SELECT id, name, code FROM accommodation_room_type WHERE deleted_at IS NULL AND active = 1"
      )
      .all() as { id: string; name: string; code: string }[];
    const known = (id: string | undefined): string | undefined =>
      live.some((type) => type.id === id) ? id : undefined;
    const called = (name: string): string | undefined =>
      live.find((type) =>
        [type.name, type.code].some(
          (own) => foldTurkish(own) === foldTurkish(name)
        )
      )?.id;
    const names = new Set(
      listed.flatMap(({ rooms }) => rooms.map(({ name }) => name))
    );
    return new Map(
      [...names].map((name) => [
        name,
        known(told[name]) ??
          known(learned[name]) ??
          called(name) ??
          (live.length === 1 ? (live[0] as { id: string }).id : null),
      ])
    );
  };

  // The condition on an empty number is the index's own: without it every booking is read.
  const byReference = data.db.prepare(
    `SELECT id FROM accommodation_booking WHERE voucher_no = ?1 AND voucher_no <> '' AND deleted_at IS NULL
       AND (channel_id = ?2 OR (channel_id IS NULL AND channel = 'online'))
     ORDER BY channel_id IS NULL, created_at DESC LIMIT 1`
  );
  /** The program's booking with the channel's number; one typed by hand is known by it too. */
  const knownBy = (channel: string, reference: string): Known | null => {
    const found = byReference.get(reference, channel) as
      { id: string } | undefined;
    if (found === undefined) return null;
    const head = bookings.need(found.id);
    const said = JSON.parse(head.channel_said_json) as Partial<Said>;
    return {
      head,
      live: bookings
        .rowsOf(found.id)
        .filter(({ status }) => status === "active" || status === "in_house"),
      said: said.rooms === undefined ? null : (said as Said),
    };
  };
  const paidOf = data.db.prepare(
    "SELECT COALESCE(SUM(paid), 0) AS paid FROM accommodation_folio WHERE booking_id = ? AND deleted_at IS NULL"
  );
  const nameOf = (type: string): string =>
    typeOf(world, type)["name"] as string;

  /** Runs what may be refused and leaves nothing of it behind. */
  const tried = (work: () => void): EngineError | null => {
    const UNDO = new Error("undo");
    return refusalOf(() => {
      try {
        operations.transaction(() => {
          work();
          throw UNDO;
        });
      } catch (error) {
        if (error !== UNDO) throw error;
      }
    });
  };

  const plansOf = (input: ListInput) => {
    const channel = needChannel(input.channel);
    const listed = readChannelList(input.rows, input.mapping);
    if (listed.length === 0)
      throw accommodationError(
        "INVALID",
        "Dosyada rezervasyon bulunamadı; “Rezervasyon no” sütununu kontrol edin.",
        "mapping.reference"
      );
    const types = typesOf(listed, channel.types, input.types);
    const seller: SalesChannel = channel;
    return {
      channel,
      types,
      plans: listed.map((one) => planOf(one, { ...input, seller, types })),
    };
  };

  type Plan = {
    readonly listed: ListedBooking;
    readonly kind: ChannelRowKind;
    readonly known: Known | null;
    readonly why: string | null;
    /** Writes it; `reason` lets it be sold over a full type. */
    readonly apply: ((reason: string) => void) | null;
  };
  const planOf = (
    listed: ListedBooking,
    {
      board,
      seller,
      types,
    }: Pick<ListInput, "board"> & {
      readonly seller: SalesChannel;
      readonly types: ReadonlyMap<string, string | null>;
    }
  ): Plan => {
    const { isCancelled, name, problem, reference, rooms } = listed;
    const known = knownBy(seller.id, reference);
    const plan = (
      kind: ChannelRowKind,
      why: string | null = null,
      apply: Plan["apply"] = null
    ): Plan => ({ listed, kind, known, why, apply });
    const said = JSON.stringify({ rooms, isCancelled } satisfies Said);
    const typeIn = (room: ListedRoom): string => types.get(room.name) as string;
    const requestOf = (room: ListedRoom, reason: string): RoomRequest => ({
      roomType: typeIn(room),
      room: null,
      arrivalOn: room.arrivalOn,
      departureOn: room.departureOn,
      adults: room.adults,
      childAges: room.childAges,
      board,
      manual:
        room.total === null
          ? null
          : { total: room.total, reason: PRICE_REASON },
      overbookReason: reason,
    });
    /** Whether the booking stands as the list has it, whoever wrote it so. */
    const standsSo = ({ live }: Known): boolean => {
      const key = (
        arrival: string,
        departure: string,
        type: string | null | undefined
      ): string => [arrival, departure, type].join(" ");
      const listedTotal = rooms.reduce<number | null>(
        (sum, { total }) =>
          sum === null || total === null ? null : sum + total,
        0
      );
      return (
        live.length === rooms.length &&
        (listedTotal === null ||
          live.reduce((sum, { total }) => sum + total, 0) === listedTotal) &&
        live
          .map((row) => key(row.arrival_on, row.departure_on, row.room_type_id))
          .sort()
          .join() ===
          rooms
            .map((room) =>
              key(room.arrivalOn, room.departureOn, types.get(room.name))
            )
            .sort()
            .join()
      );
    };

    if (problem !== null) return plan("issue", problem);
    if (known === null) {
      if (isCancelled) return plan("past", "Kanalda iptal; programda yok.");
      if (rooms.every(({ departureOn }) => departureOn <= clock.today()))
        return plan("past", "Çıkış günü geçmiş.");
    } else {
      const { head, live, said: before } = known;
      const isOver = live.length === 0;
      if (before !== null && JSON.stringify(before) === said)
        return plan("same");
      if (isCancelled) {
        if (isOver) return plan("same");
        if (live.some(({ status }) => status === "in_house"))
          return plan(
            "issue",
            "Kanalda iptal, ama misafir içeride; rezervasyonun sayfasından bakın."
          );
        const { paid } = paidOf.get(head.id) as { paid: number };
        return plan(
          "cancelled",
          paid > 0 ? "Alınmış ödeme var; iadesini hesabından yapın." : null,
          () => {
            bookings.end(head.id, "cancelled", CANCEL_REASON);
            keep(head.id, said);
          }
        );
      }
      if (standsSo(known)) return plan("same");
      if (isOver)
        return plan(
          "issue",
          head.status === "checked_out"
            ? "Misafir çıkmış; değişen tutarı hesabından düzeltin."
            : "Programda iptal ya da gelmedi olarak kapanmış; yeniden gelecekse yeni rezervasyon yazın."
        );
      if (live.some(({ status }) => status === "in_house"))
        return plan(
          "issue",
          "Misafir içeride; değişikliği rezervasyonun sayfasından yazın."
        );
    }
    const unknown = rooms.find(({ name: room }) => types.get(room) === null);
    if (unknown !== undefined)
      return plan(
        "issue",
        unknown.name === ""
          ? "Listede oda tipi yok; karşılığını seçin."
          : `“${unknown.name}” için oda tipini seçin.`
      );
    if (known === null)
      return plan("new", null, (reason) => {
        bookings.create(
          {
            contactName: name,
            phone: listed.phone,
            email: listed.email,
            guest: null,
            contract: null,
            channel: "online",
            source: { channel: seller, said },
            voucherNo: reference,
            segment: "online",
            groupName: "",
            optionUntil: null,
            note: listed.note,
          },
          rooms.map((room) => requestOf(room, reason))
        );
      });
    const { head, live, said: before } = known;
    return plan("changed", null, (reason) => {
      // What left the list first: the others may need its place.
      for (const row of live.slice(rooms.length))
        bookings.updateRoom(row, { status: "cancelled" });
      rooms.forEach((room, index) => {
        const row = live[index];
        if (row === undefined) {
          bookings.addRoom(head.id, requestOf(room, reason));
          return;
        }
        const last = before?.rooms[index];
        const request = {
          ...requestOf(room, reason),
          board: row.board_code,
          // The house may have given a better room: it stays unless the channel sold another.
          roomType:
            last !== undefined && last.name === room.name
              ? row.room_type_id
              : typeIn(room),
        };
        const plannedIn = (own: string | null): Row =>
          bookings.planChange(row, { ...request, room: own });
        const own =
          request.roomType === row.room_type_id || last?.name === room.name
            ? row.room_id
            : null;
        bookings.updateRoom(row, inOwnRoom(plannedIn, own));
      });
      bookings.settle(head.id);
      keep(head.id, said);
    });
  };
  /** In the room it was given, or without one when that is taken on the new nights. */
  const inOwnRoom = (
    planned: (room: string | null) => Row,
    own: string | null
  ) => {
    if (own === null) return planned(null);
    try {
      return planned(own);
    } catch (error) {
      if (error instanceof EngineError && error.code === "CONFLICT")
        return planned(null);
      throw error;
    }
  };
  const keep = (booking: string, said: string): void => {
    bookings.update(booking, bookings.need(booking).version, {
      channel_said_json: said,
    });
  };

  /** What frees rooms goes first, then what moves, then what is new. */
  const inTurn = (plans: readonly Plan[]): readonly Plan[] =>
    (["cancelled", "changed", "new"] as const).flatMap((kind) =>
      plans.filter((plan) => plan.kind === kind)
    );
  const isFull = (error: unknown): boolean =>
    error instanceof EngineError && error.details["reason"] === "soldOut";

  const stayOf = (
    rooms: readonly (Omit<Stay, "rooms"> & { type: string })[]
  ): Stay => {
    const counts = new Map<string, number>();
    for (const { type } of rooms) counts.set(type, (counts.get(type) ?? 0) + 1);
    return {
      arrivalOn: rooms.map(({ arrivalOn }) => arrivalOn).sort()[0] as string,
      departureOn: rooms
        .map(({ departureOn }) => departureOn)
        .sort()
        .at(-1) as string,
      rooms: [...counts]
        .map(([type, count]) =>
          count === 1 ? type : `${String(count)} ${type}`
        )
        .join(", "),
      total: rooms.reduce<number | null>(
        (sum, { total }) =>
          sum === null || total === null ? null : sum + total,
        0
      ),
    };
  };

  return {
    preview: (input) => {
      const { plans, types } = plansOf(input);
      const outcome = new Map<
        Plan,
        Pick<ListedRow, "kind" | "why" | "canPick">
      >();
      // As they would be written, one after another: the last room goes to the first who asks.
      tried(() => {
        const waiting: Plan[] = [];
        for (const plan of inTurn(plans)) {
          const { apply, kind, why } = plan as Plan & {
            apply: (reason: string) => void;
          };
          const refusal = refusalOf(() =>
            operations.transaction(() => apply(""))
          );
          if (refusal === null) {
            outcome.set(plan, { kind, why, canPick: true });
            continue;
          }
          const isTaken = isFull(refusal) || refusal.code === "CONFLICT";
          outcome.set(plan, {
            kind: isTaken ? "conflict" : "issue",
            why: refusal.message.replace(ASK, ""),
            canPick: false,
          });
          if (isFull(refusal)) waiting.push(plan);
        }
        for (const plan of waiting)
          if (tried(() => plan.apply?.(TRIAL_REASON)) === null)
            outcome.set(plan, {
              ...(outcome.get(plan) as Pick<ListedRow, "kind" | "why">),
              canPick: true,
            });
      });
      return {
        roomNames: [...types].map(([name, roomType]) => ({ name, roomType })),
        rows: plans
          .map((plan): ListedRow => {
            const { kind, known, listed, why } = plan;
            const shown = outcome.get(plan) ?? { kind, why, canPick: false };
            return {
              reference: listed.reference,
              name: listed.name,
              ...stayOf(
                listed.rooms.map((room) => {
                  const type = types.get(room.name) ?? null;
                  return {
                    ...room,
                    type: type === null ? room.name : nameOf(type),
                  };
                })
              ),
              ...shown,
              booking: known?.head.id ?? null,
              before:
                known === null || kind !== "changed"
                  ? null
                  : stayOf(
                      known.live.map((row) => ({
                        arrivalOn: row.arrival_on,
                        departureOn: row.departure_on,
                        total: row.total,
                        type: nameOf(row.room_type_id),
                      }))
                    ),
            };
          })
          .sort((one, other) => RANK[one.kind] - RANK[other.kind]),
      };
    },
    commit: ({ overbookReason, picked, ...input }) => {
      const { channel, plans, types } = plansOf(input);
      const wanted = new Set(picked);
      const chosen = inTurn(
        plans.filter(({ listed }) => wanted.has(listed.reference))
      );
      if (chosen.length === 0)
        throw accommodationError(
          "CONFLICT",
          "Bu listede alınacak yeni ya da değişen rezervasyon yok."
        );
      const write = ({ apply, listed }: Plan, reason: string): void => {
        const refusal = refusalOf(() =>
          operations.transaction(() => apply?.(reason))
        );
        if (refusal === null) return;
        const { code, details, message } = refusal;
        throw new EngineError(
          `${listed.name} (${listed.reference}): ${message}`,
          code,
          {
            fields: isFull(refusal)
              ? [{ field: "overbookReason", message }]
              : [],
            details,
          }
        );
      };
      // Those that find no free room go last: they may not take another's.
      const full: Plan[] = [];
      for (const plan of chosen)
        try {
          write(plan, "");
        } catch (error) {
          if (overbookReason === "" || !isFull(error)) throw error;
          full.push(plan);
        }
      for (const plan of full) write(plan, overbookReason);
      const count = (kind: ChannelRowKind): number =>
        chosen.filter((plan) => plan.kind === kind).length;
      const taken = {
        opened: count("new"),
        changed: count("changed"),
        cancelled: count("cancelled"),
      };
      imports.insert({
        channel_id: channel.id,
        file_name: input.fileName,
        imported_at: new Date(clock.now()).toISOString(),
        result_json: JSON.stringify(taken),
      });
      const learned = JSON.stringify({
        ...channel.types,
        ...Object.fromEntries(
          [...types].filter(([, roomType]) => roomType !== null)
        ),
      });
      if (learned !== JSON.stringify(channel.types))
        channels.update(channel.id, channel.version, {
          room_type_map_json: learned,
        });
      return taken;
    },
  };
};

export { createChannelImport };
