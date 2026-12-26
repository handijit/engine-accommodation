import { uniqueKey } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import {
  accommodationError,
  BLOCK,
  BOARDS,
  capacityIssue,
  freeByNight,
  freeRooms,
  ROOM,
  ROOM_TYPE,
  roomConflicts,
} from "@handijitcom/engine-accommodation";
import type { BoardCode, Take } from "@handijitcom/engine-accommodation";
import { EngineError } from "@handijitcom/engine-kit";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { allotmentLeft } from "../allotment";
import { calendarItems } from "../calendar";
import { day, id, isStay, party, stayDays } from "../input";
import { quoteStay } from "../quote";
import type { QuoteRequest } from "../quote";
import { ACCOMMODATION_TABLE } from "../schema";
import { inText, roomHas, searchIn } from "../search";
import type { AccommodationWorld } from "../world";

/** Days a room was not one of the rooms on sale; `to` is the day it was opened again. */
type OffSale = { readonly from: string; readonly to: string | null };

/** The most days the calendar shows at once. */
const MAX_CALENDAR_DAYS = 62;
/** A room as people say it: its number, and its name when it has one. */
const roomTitle = (alias: string): string =>
  `(CASE WHEN ${alias}.name = '' OR ${alias}.name = ${alias}.code THEN ${alias}.code ELSE ${alias}.code || ' · ' || ${alias}.name END)`;
/** Whether something names a room or a type, now or in the past. */
const isUsed = (
  { data }: Pick<AccommodationWorld, "data">,
  column: "room_id" | "room_type_id",
  id: string
): boolean =>
  data.db
    .prepare(
      `SELECT 1 FROM accommodation_booking_room WHERE ${column} = ? AND deleted_at IS NULL LIMIT 1`
    )
    .get(id) !== undefined;

const refuseCode = (
  { data }: Pick<AccommodationWorld, "data">,
  table: string,
  code: string,
  id: string | undefined
): void => {
  if (
    data.db
      .prepare(
        `SELECT 1 FROM ${table} WHERE code_key = ? AND id <> ? AND deleted_at IS NULL`
      )
      .get(uniqueKey(code), id ?? "") !== undefined
  )
    throw accommodationError("CONFLICT", "Bu kod kullanılıyor.", "code");
};

const roomTypeRecord = (world: AccommodationWorld): RecordService =>
  tableRecord(world.data, {
    table: ACCOMMODATION_TABLE.room_type,
    select: `t.code AS code, t.name AS name, t.base_adults AS base_adults,
      t.max_adults AS max_adults, t.max_children AS max_children, t.extra_beds AS extra_beds,
      t.active AS active, t.hidden AS hidden, (SELECT COUNT(*) FROM accommodation_room m
        WHERE m.room_type_id = t.id AND m.deleted_at IS NULL) AS room_count`,
    booleans: ["active"],
    name: "t.name",
    sorts: { code: "t.code_key" },
    filters: { active: "t.active" },
    keys: { code: "code_key" },
    write: ({ value, previous }) => {
      const code = value("code") as string;
      refuseCode(world, "accommodation_room_type", code, previous?.id);
      return {
        code,
        code_key: uniqueKey(code),
        name: value("name"),
        base_adults: value("base_adults"),
        max_adults: value("max_adults"),
        max_children: value("max_children"),
        extra_beds: value("extra_beds"),
        active: value("active"),
      };
    },
    canRemove: (row) => {
      if (
        (row["room_count"] as number) > 0 ||
        isUsed(world, "room_type_id", row.id)
      )
        throw accommodationError(
          "CONFLICT",
          "Odası ya da rezervasyonu olan oda tipi silinmez; “Kullanımda” işaretini kaldırın."
        );
    },
  });

const roomRecord = (world: AccommodationWorld): RecordService => {
  const { data, setting } = world;
  const types = createStore(data, ACCOMMODATION_TABLE.room_type);
  /** The type behind a room sold by its name: it is called what the room is called. */
  const ownType = (
    value: (field: string) => unknown,
    previous: RecordServiceRow | null
  ): string => {
    const code = value("code") as string;
    const adults = (value("base_adults") as number | null) ?? 2;
    const row = {
      code,
      code_key: uniqueKey(code),
      name: (value("name") as string | null) ?? code,
      base_adults: adults,
      max_adults: Math.max(
        adults,
        (value("max_adults") as number | null) ?? adults
      ),
      max_children: (value("max_children") as number | null) ?? 1,
      hidden: true,
    };
    const kept = previous?.["room_type"] as string | undefined;
    if (kept === undefined) return types.insert(row)["id"] as string;
    types.update(kept, (types.get(kept) as { version: number }).version, row);
    return kept;
  };
  /** The days it was off sale, with today's change: the days behind stay as they were. */
  const offSale = (
    room: string | undefined,
    isSellable: boolean
  ): OffSale[] => {
    const kept = data.db
      .prepare(
        "SELECT off_sale_json AS days FROM accommodation_room WHERE id = ?"
      )
      .get(room ?? "") as { days: string } | undefined;
    const spans = JSON.parse(kept?.days ?? "[]") as OffSale[];
    const last = spans.at(-1);
    const isOff = last?.to === null;
    if (isOff !== isSellable) return spans;
    const today = world.clock.today();
    if (!isSellable) return [...spans, { from: today, to: null }];
    return [
      ...spans.slice(0, -1),
      // Closed and opened on one day, it was on sale.
      ...(last === undefined || last.from >= today
        ? []
        : [{ from: last.from, to: today }]),
    ];
  };
  return tableRecord(data, {
    table: ACCOMMODATION_TABLE.room,
    joins: "JOIN accommodation_room_type y ON y.id = t.room_type_id",
    select: `t.code AS code, NULLIF(t.name, '') AS name, t.room_type_id AS room_type,
      y.base_adults AS base_adults, y.max_adults AS max_adults, y.max_children AS max_children,
      NULLIF(t.floor, '') AS floor, NULLIF(t.features, '') AS features, t.sellable AS sellable,
      y.name AS type_name, ${roomTitle("t")} AS title`,
    booleans: ["sellable"],
    name: "t.code_key",
    sorts: { code: "t.code_key", floor: "t.floor" },
    filters: { "room-type": "t.room_type_id", sellable: "t.sellable" },
    keys: { code: "code_key" },
    write: ({ value, previous }) => {
      const code = value("code") as string;
      refuseCode(world, "accommodation_room", code, previous?.id);
      const isByName = setting<string>("core.sellBy") === "room";
      const name = value("name") as string | null;
      if (!isByName && value("room_type") === null)
        throw accommodationError("INVALID", "Oda tipini seçin.", "room_type");
      if (
        previous !== null &&
        !isByName &&
        previous["room_type"] !== value("room_type") &&
        world.house
          .planOf({ arrivalOn: world.clock.today(), departureOn: "9999-12-31" })
          .takes.some(
            (take) => take.roomId === previous.id && take.kind === "booking"
          )
      )
        throw accommodationError(
          "CONFLICT",
          "Bu odada konaklayan ya da gelecek rezervasyon var; tipi sonra değiştirin.",
          "room_type"
        );
      return {
        code,
        code_key: uniqueKey(code),
        name: name ?? "",
        room_type_id: isByName ? ownType(value, previous) : value("room_type"),
        floor: value("floor") ?? "",
        features: value("features") ?? "",
        sellable: value("sellable"),
        off_sale_json: JSON.stringify(
          offSale(previous?.id, value("sellable") as boolean)
        ),
      };
    },
    canRemove: (row) => {
      if (isUsed(world, "room_id", row.id))
        throw accommodationError(
          "CONFLICT",
          "Rezervasyonu olan oda silinmez; “Satışa açık” işaretini kaldırın."
        );
    },
    removed: (row) => {
      const type = types.get(row["room_type"] as string) as {
        id: string;
        version: number;
        hidden: number;
      };
      if (type.hidden === 1) types.remove(type.id, type.version);
    },
  });
};

/** Refuses a room that something else has in those nights, saying what. */
const refuseTaken = (takes: readonly Take[], field: string): void => {
  if (takes.length === 0) return;
  throw accommodationError(
    "CONFLICT",
    takes.some(({ kind }) => kind === "block")
      ? "Bu oda o gecelerde satış dışı."
      : "Bu oda o gecelerde başka bir rezervasyonda.",
    field,
    {
      reason: "roomTaken",
      conflicts: takes.map(({ id: taker, kind }) => ({ id: taker, kind })),
    }
  );
};

const blockRecord = (world: AccommodationWorld): RecordService => {
  const { clock, data, house } = world;
  const blocks = createStore(data, ACCOMMODATION_TABLE.room_block);
  const text = searchIn([roomHas("t.room_id"), inText("t.search")]);
  const service = tableRecord(data, {
    table: ACCOMMODATION_TABLE.room_block,
    joins: "JOIN accommodation_room m ON m.id = t.room_id",
    select: `t.room_id AS room, t.starts_on AS starts_on, t.ends_on AS ends_on,
      t.kind AS block_kind, t.reason AS reason, ${roomTitle("m")} AS room_title`,
    name: "t.starts_on",
    sorts: { ends_on: "t.ends_on" },
    filters: { ...text.filter, kind: "t.kind", room: "t.room_id" },
    write: ({ value, previous }) => {
      const room = value("room") as string;
      if (
        previous !== null &&
        previous["room"] !== room &&
        (previous["starts_on"] as string) < clock.today()
      )
        throw accommodationError(
          "WRONG_STATUS",
          "Başlamış kaydın odası değişmez; bu kaydı silin, öteki oda için yenisini açın.",
          "room"
        );
      const days = {
        arrivalOn: value("starts_on") as string,
        departureOn: value("ends_on") as string,
      };
      refuseTaken(
        roomConflicts(
          room,
          { ...days, ...(previous === null ? {} : { except: previous.id }) },
          house.planOf(days)
        ),
        "room"
      );
      return {
        room_id: room,
        starts_on: days.arrivalOn,
        ends_on: days.departureOn,
        kind: value("block_kind"),
        reason: value("reason"),
      };
    },
  });
  return {
    ...service,
    list: text.list(service.list),
    // One that has begun ends today instead: the nights behind stay off sale.
    remove: ({ id: block, version }, previous) => {
      const today = clock.today();
      if ((previous["starts_on"] as string) >= today)
        service.remove({ id: block, version }, previous);
      else if ((previous["ends_on"] as string) > today)
        blocks.update(block, version, { ends_on: today });
      else
        throw accommodationError(
          "WRONG_STATUS",
          "Bu kaydın geceleri geçti; geçmiş günlerde satış dışı olarak kalır."
        );
    },
  };
};

/** What a stay costs with each board on sale; one without a price is left out. */
const pricesOf = (
  world: AccommodationWorld,
  request: Omit<QuoteRequest, "board">
): { board: BoardCode; label: string; total: number }[] => {
  const sold = world.setting<readonly BoardCode[]>("pricing.boards");
  return BOARDS.filter(({ value }) => sold.includes(value)).flatMap(
    ({ value: board, label }) => {
      try {
        return [
          {
            board,
            label,
            total: quoteStay(world, { ...request, board }).total,
          },
        ];
      } catch (error) {
        if (error instanceof EngineError && error.code === "INVALID") return [];
        throw error;
      }
    }
  );
};

type RoomRow = {
  readonly id: string;
  readonly title: string;
  readonly typeId: string;
  readonly typeName: string;
};

/** `rooms`: the types, the rooms, the nights one is not sold, and who has which. */
const roomsModule = (world: AccommodationWorld): OperationTable => {
  const { bridge, data, house, operations } = world;
  const roomsOf = (roomType: string | null): RoomRow[] =>
    data.db
      .prepare(
        `SELECT m.id AS id, ${roomTitle("m")} AS title, m.room_type_id AS typeId, y.name AS typeName
         FROM accommodation_room m JOIN accommodation_room_type y ON y.id = m.room_type_id
         WHERE m.deleted_at IS NULL AND (?1 IS NULL OR m.room_type_id = ?1) ORDER BY m.code_key`
      )
      .all(roomType) as RoomRow[];
  /** The types on sale, a room sold by its name among them. */
  const typesOnSale = (): RecordServiceRow[] =>
    world
      .record(ROOM_TYPE.id)
      .list({
        search: "",
        filters: { active: true },
        sort: { field: "name", direction: "asc" },
        offset: 0,
        limit: 500,
      })
      .rows.filter((row) => (row["room_count"] as number) > 0);
  const stay = z.object(stayDays);

  return {
    ...bridge(ROOM_TYPE, roomTypeRecord(world)),
    ...bridge(ROOM, roomRecord(world)),
    ...bridge(BLOCK, blockRecord(world)),
    ...operationTable(operations, "rooms", {
      "rooms.calendar": operation({
        input: z.object({
          from: day,
          days: z.number().int().min(1).max(MAX_CALENDAR_DAYS),
          roomType: id.nullable().default(null),
        }),
        run: ({ from, days, roomType }) => {
          const range = { arrivalOn: from, departureOn: addDays(from, days) };
          const plan = house.planOf(range);
          const types = new Set(roomsOf(roomType).map(({ typeId }) => typeId));
          const free = new Map<string, number>();
          for (const type of types)
            for (const { on, free: left } of freeByNight(type, range, plan))
              free.set(on, (free.get(on) ?? 0) + left);
          return {
            from,
            days,
            rooms: roomsOf(roomType),
            items: calendarItems(world, range, roomType),
            // The rooms left on each night, below zero where a type is sold twice.
            free: [...free].map(([on, left]) => ({ on, free: left })),
          };
        },
      }),
      // "Müsaitlik sor": what a caller asks on the phone, every type with its place and its prices.
      "rooms.availability": operation({
        input: z
          .object({
            ...stayDays,
            ...party,
            /** Asked for an agency: its prices, its allotment. */
            contract: id.nullable().default(null),
            /** The day it was booked on, when it is not booked now. */
            bookedOn: day.optional(),
          })
          .superRefine(isStay),
        run: ({ adults, bookedOn, childAges, contract, ...asked }) => {
          const plan = house.planOf(asked);
          return typesOnSale().map((type) => {
            const nights = freeByNight(type.id, { ...asked, contract }, plan);
            const allotted =
              contract === null
                ? []
                : allotmentLeft(
                    data.db,
                    { contract, roomType: type.id },
                    asked
                  );
            const free = Math.max(
              0,
              Math.min(...nights.map((night) => night.free))
            );
            /** What the agency has left of its own rooms; null: it is sold freely. */
            const allotment =
              allotted.length === 0
                ? null
                : Math.max(0, Math.min(...allotted.map(({ left }) => left)));
            const issue = capacityIssue(
              {
                baseAdults: type["base_adults"] as number,
                maxAdults: type["max_adults"] as number,
                maxChildren: type["max_children"] as number,
              },
              { adults, childAges }
            );
            return {
              id: type.id,
              name: type["name"] as string,
              roomCount: type["room_count"] as number,
              free: Math.min(free, allotment ?? free),
              allotment,
              /** Nothing is left but what the agencies keep. */
              isHeld:
                free === 0 &&
                nights.every((night) => night.free > 0 || night.held > 0),
              nights,
              /** Why the party does not fit, or null. */
              issue: issue?.message ?? null,
              prices:
                issue === null
                  ? pricesOf(world, {
                      ...asked,
                      roomType: type.id,
                      adults,
                      childAges,
                      contract,
                      bookedOn,
                    })
                  : [],
            };
          });
        },
      }),
      "rooms.free": operation({
        input: stay
          .extend({
            roomType: id,
            except: id.optional(),
          })
          .superRefine(isStay),
        run: ({ roomType, except, ...asked }) => {
          const titles = new Map(
            roomsOf(roomType).map(({ id: room, title }) => [room, title])
          );
          return freeRooms(
            roomType,
            { ...asked, ...(except === undefined ? {} : { except }) },
            house.planOf(asked)
          ).map((room) => ({ id: room, title: titles.get(room) as string }));
        },
      }),
    }),
  };
};

export { refuseTaken, roomsModule, roomTitle };
