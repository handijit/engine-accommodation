import { uniqueKey } from "@handijitcom/data";
import type { WireCell } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import {
  accommodationError,
  CHANNEL,
  CHANNEL_FIELDS,
  dayRanges,
  freeByNight,
} from "@handijitcom/engine-accommodation";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Bookings } from "../bookings";
import { createChannelImport } from "../channel-import";
import { board, day, id } from "../input";
import { typeOf } from "../quote";
import { ACCOMMODATION_TABLE } from "../schema";
import type { AccommodationWorld } from "../world";

/** The most days the close list, and the most a calendar file, looks ahead. */
const MAX_CLOSE_DAYS = 92;
const CALENDAR_DAYS = 365;
/** The most rows one list may have. */
const MAX_LIST_ROWS = 5_000;

const channelRecord = (world: AccommodationWorld): RecordService => {
  const { data } = world;
  const imports = createStore(data, ACCOMMODATION_TABLE.channel_import);
  const taken = data.db.prepare(
    "SELECT 1 FROM accommodation_channel WHERE name_key = ? AND id <> ? AND deleted_at IS NULL"
  );
  const sold = data.db.prepare(
    "SELECT 1 FROM accommodation_booking WHERE channel_id = ? AND deleted_at IS NULL LIMIT 1"
  );
  return tableRecord(data, {
    table: ACCOMMODATION_TABLE.channel,
    joins: `LEFT JOIN party_account ca ON ca.id = t.account_id
      LEFT JOIN party_contact cc ON cc.id = ca.contact_id`,
    select: `t.name AS name, t.account_id AS account, cc.name AS account_name,
      NULLIF(t.commission_pct, 0) AS commission_pct, t.active AS active,
      (SELECT MAX(i.imported_at) FROM accommodation_channel_import i
        WHERE i.channel_id = t.id AND i.deleted_at IS NULL) AS imported_at`,
    booleans: ["active"],
    name: "t.name",
    sorts: { name: "t.name_key" },
    filters: { active: "t.active" },
    keys: { name: "name_key" },
    write: ({ value, previous }) => {
      const name = value("name") as string;
      if (taken.get(uniqueKey(name), previous?.id ?? "") !== undefined)
        throw accommodationError("CONFLICT", "Bu kanal zaten var.", "name");
      return {
        name,
        name_key: uniqueKey(name),
        account_id: value("account"),
        commission_pct: value("commission_pct") ?? 0,
        active: value("active"),
      };
    },
    canRemove: ({ id: channel }) => {
      if (sold.get(channel) !== undefined)
        throw accommodationError(
          "CONFLICT",
          "Rezervasyonu olan kanal silinmez; “Kullanımda” işaretini kaldırın."
        );
    },
    removed: ({ id: channel }) => {
      for (const row of imports.list({
        where: "channel_id = ?",
        params: [channel],
      }))
        imports.remove(row["id"] as string, row["version"] as number);
    },
  });
};

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const column = z.number().int().min(0);
const isRequired = (key: string): boolean =>
  CHANNEL_FIELDS.some((field) => field.key === key && field.required);
const list = {
  channel: id,
  fileName: z.string().trim().max(200).default(""),
  rows: z
    .array(z.array(cell).max(200))
    .min(1, "Dosyada satır yok.")
    .max(
      MAX_LIST_ROWS,
      `Bir listede en çok ${MAX_LIST_ROWS.toLocaleString("tr-TR")} satır alınır; tarih aralığını daraltın.`
    ),
  /** The column each field is read from. */
  mapping: z.object(
    Object.fromEntries(
      CHANNEL_FIELDS.map(({ key, label }) => [
        key,
        isRequired(key)
          ? z.number(`“${label}” sütununu seçin.`).int().min(0)
          : column.optional(),
      ])
    )
  ),
  /** The house's type for each room as the channel calls it. */
  types: z.record(z.string(), id).default({}),
  board: board.default("BB"),
};

/** A calendar file's text: nothing in it but the days that are full. */
const calendarText = (
  ranges: readonly { readonly from: string; readonly to: string }[],
  { key, at, program }: { key: string; at: string; program: string }
): string => {
  const plain = (text: string): string => text.replace(/[-:]|\.\d+/g, "");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//Han Dijit//${program}//TR`,
    "CALSCALE:GREGORIAN",
    ...ranges.flatMap(({ from, to }) => [
      "BEGIN:VEVENT",
      `UID:${key}-${plain(from)}`,
      `DTSTAMP:${plain(at)}`,
      `DTSTART;VALUE=DATE:${plain(from)}`,
      // The day after the last night: the event's end is not in it.
      `DTEND;VALUE=DATE:${plain(addDays(to, 1))}`,
      "SUMMARY:Dolu",
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
    "",
  ].join("\r\n");
};

/** `channels`: the sites the rooms are sold on, their lists, and what to close on them. */
const channelsModule = (
  world: AccommodationWorld,
  bookings: Bookings
): OperationTable => {
  const { bridge, clock, data, house, operations, program } = world;
  const imports = createChannelImport(world, bookings);
  /** The nights a type is full, as ranges; nobody but an agency may still have a room of it. */
  const fullOf = (
    roomType: string,
    days: { readonly arrivalOn: string; readonly departureOn: string },
    plan = house.planOf(days)
  ) =>
    dayRanges(
      freeByNight(roomType, { ...days, contract: null }, plan)
        .filter(({ free }) => free <= 0)
        .map(({ on }) => on),
      (on) => addDays(on, 1)
    );

  return {
    ...bridge(CHANNEL, channelRecord(world)),
    ...operationTable(operations, "channels", {
      "channels.import.preview": operation({
        input: z.object(list),
        run: ({ rows, ...input }) =>
          imports.preview({ ...input, rows: rows as WireCell[][] }),
      }),
      "channels.import.commit": operation({
        input: z.object({
          ...list,
          /** The bookings taken, by the channel's number. */
          picked: z.array(z.string()).max(MAX_LIST_ROWS),
          /** Why those of them are sold that find no free room; empty: none is. */
          overbookReason: z.string().trim().max(300).default(""),
        }),
        undo: "Kanal listesi alındı",
        run: ({ rows, ...input }) =>
          imports.commit({ ...input, rows: rows as WireCell[][] }),
      }),
      "channels.closeList": operation({
        input: z
          .object({ from: day, to: day })
          .refine(({ from, to }) => to >= from, {
            path: ["to"],
            message: "Son gün ilk günden önce olamaz.",
          })
          .refine(({ from, to }) => to < addDays(from, MAX_CLOSE_DAYS), {
            path: ["to"],
            message: `En çok ${String(MAX_CLOSE_DAYS)} güne bakılır.`,
          }),
        run: ({ from, to }) => {
          const days = { arrivalOn: from, departureOn: addDays(to, 1) };
          const plan = house.planOf(days);
          return data.db
            .prepare(
              `SELECT y.id AS id, y.name AS name FROM accommodation_room_type y
               WHERE y.deleted_at IS NULL AND y.active = 1 AND EXISTS (SELECT 1 FROM accommodation_room m
                 WHERE m.room_type_id = y.id AND m.deleted_at IS NULL AND m.sellable = 1)
               ORDER BY y.name, y.id`
            )
            .all()
            .map((row) => {
              const type = row as { id: string; name: string };
              return { ...type, closed: fullOf(type.id, days, plan) };
            });
        },
      }),
      "channels.ics.export": operation({
        input: z.object({ roomType: id }),
        run: ({ roomType }) => {
          const name = typeOf(world, roomType)["name"] as string;
          const today = clock.today();
          return {
            fileName: `${name} dolu günler ${today}.ics`,
            text: calendarText(
              fullOf(roomType, {
                arrivalOn: today,
                departureOn: addDays(today, CALENDAR_DAYS),
              }),
              {
                key: roomType,
                at: new Date(clock.now()).toISOString(),
                program: program.name,
              }
            ),
          };
        },
      }),
    }),
  };
};

export { channelsModule };
