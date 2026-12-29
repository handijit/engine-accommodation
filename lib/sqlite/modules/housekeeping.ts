import { searchText, uniqueKey } from "@handijitcom/data";
import { createSequences, createStore } from "@handijitcom/data/sqlite";
import {
  accommodationError,
  LOST_ITEM,
  ROOM,
  ROOM_KEEPER,
  shareTasks,
} from "@handijitcom/engine-accommodation";
import type { RoomState, RoomTask } from "@handijitcom/engine-accommodation";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Housekeeping, TaskRow } from "../housekeeping";
import { day, id, nothing, reason } from "../input";
import { ACCOMMODATION_TABLE } from "../schema";
import type { AccommodationWorld } from "../world";
import { roomTitle } from "./rooms";

/** Where an item was found, as people say it: the room, the place, or both. */
const WHERE = `TRIM(CASE WHEN m.id IS NULL THEN '' ELSE 'Oda ' || ${roomTitle("m")} END
  || CASE WHEN m.id IS NULL OR t.place = '' THEN '' ELSE ', ' END || t.place)`;

const lostItemRecord = ({ data }: AccommodationWorld): RecordService => {
  const sequences = createSequences(data);
  return tableRecord(data, {
    table: ACCOMMODATION_TABLE.lost_item,
    joins: "LEFT JOIN accommodation_room m ON m.id = t.room_id",
    select: `t.code AS code, t.description AS description, t.found_on AS found_on,
      t.room_id AS room, NULLIF(t.place, '') AS place, NULLIF(t.found_by, '') AS found_by,
      ${WHERE} AS "where", t.status AS state, NULLIF(t.returned_to, '') AS returned_to,
      t.closed_on AS closed_on`,
    name: "t.found_on",
    sorts: { found_on: "t.found_on" },
    filters: { state: "t.status" },
    write: ({ value, previous }) => {
      if (previous !== null && previous["state"] !== "stored")
        throw accommodationError(
          "WRONG_STATUS",
          "Kapanan kayıt değişmez; bilgisi tutanağında yazılıdır."
        );
      const place = value("place") ?? "";
      if (value("room") === null && place === "")
        throw accommodationError(
          "INVALID",
          "Odayı seçin ya da nerede bulunduğunu yazın.",
          "room"
        );
      const code =
        previous === null
          ? sequences.next("accommodation.lost_item", {
              prefix: "KE-",
              width: 5,
            }).text
          : (previous["code"] as string);
      return {
        code,
        code_key: uniqueKey(code),
        description: value("description"),
        found_on: value("found_on"),
        room_id: value("room"),
        place,
        found_by: value("found_by") ?? "",
        ...(previous === null ? { status: "stored" } : {}),
      };
    },
    canRemove: (row) => {
      if (row["state"] !== "stored")
        throw accommodationError(
          "WRONG_STATUS",
          "Teslim edilen ya da elden çıkarılan eşyanın kaydı silinmez."
        );
    },
  });
};

type BoardRow = {
  readonly id: string;
  readonly title: string;
  readonly floor: string;
  readonly type_name: string;
  readonly state: RoomState;
  /** Who is in, and the day they leave. */
  readonly guest: string | null;
  readonly departure_on: string | null;
  /** Who comes today to this room. */
  readonly arrival: string | null;
  /** The day the room is sold again, when it is not sold tonight. */
  readonly closed_until: string | null;
  readonly task: RoomTask | null;
  readonly note: string | null;
  readonly staff: string | null;
  readonly staff_name: string | null;
};

/** Every room as it stands, with its open task: of a fault first, else the newest. */
const BOARD = `SELECT m.id AS id, ${roomTitle("m")} AS title, m.floor AS floor, y.name AS type_name,
    COALESCE(h.status, 'clean') AS state, b.contact_name AS guest, r.departure_on AS departure_on,
    (SELECT ab.contact_name FROM accommodation_booking_room ar
      JOIN accommodation_booking ab ON ab.id = ar.booking_id
      WHERE ar.room_id = m.id AND ar.status = 'active' AND ar.deleted_at IS NULL
        AND ar.arrival_on <= ?1 AND ar.departure_on > ?1 LIMIT 1) AS arrival,
    (SELECT k.ends_on FROM accommodation_room_block k WHERE k.room_id = m.id
      AND k.deleted_at IS NULL AND k.starts_on <= ?1 AND k.ends_on > ?1 LIMIT 1) AS closed_until,
    t.kind AS task, NULLIF(t.note, '') AS note, t.staff_id AS staff, c.name AS staff_name
  FROM accommodation_room m JOIN accommodation_room_type y ON y.id = m.room_type_id
  LEFT JOIN accommodation_hk_status h ON h.room_id = m.id AND h.deleted_at IS NULL
  LEFT JOIN accommodation_stay s ON s.room_id = m.id AND s.left_on IS NULL AND s.deleted_at IS NULL
  LEFT JOIN accommodation_booking_room r ON r.id = s.booking_room_id
  LEFT JOIN accommodation_booking b ON b.id = r.booking_id
  LEFT JOIN accommodation_hk_task t ON t.id = (SELECT o.id FROM accommodation_hk_task o
    WHERE o.room_id = m.id AND +o.status = 'open' AND o.deleted_at IS NULL
    ORDER BY o.kind = 'fault' DESC, o.business_date DESC, o.id DESC LIMIT 1)
  LEFT JOIN employee_staff e ON e.id = t.staff_id
  LEFT JOIN party_contact c ON c.id = e.contact_id
  WHERE m.deleted_at IS NULL ORDER BY m.floor, m.code_key`;

/** The rooms of the board, in the order a floor is walked. */
const boardOf = ({ clock, data }: AccommodationWorld): readonly BoardRow[] =>
  data.db.prepare(BOARD).all(clock.today()) as BoardRow[];

/** `housekeeping`: how the rooms stand, who cleans which, what is broken and what was left behind. */
const housekeepingModule = (
  world: AccommodationWorld,
  keeping: Housekeeping
): OperationTable => {
  const { bridge, clock, data, operations } = world;
  const items = createStore(data, ACCOMMODATION_TABLE.lost_item);
  const needRoom = (room: string): string => {
    if (world.record(ROOM.id).get(room) === null)
      throw accommodationError("NOT_FOUND", "Oda bulunamadı.");
    return room;
  };
  /** The staff the rooms may be given to; a person who left or who is at the desk is refused. */
  const refuseOther = (staff: readonly string[]): void => {
    const keepers = new Set(
      world
        .record("employee")
        .list({
          search: "",
          filters: { active: true },
          sort: { field: "name", direction: "asc" },
          offset: 0,
          limit: 500,
        })
        .rows.filter(({ title }) => title === ROOM_KEEPER)
        .map((row) => row.id)
    );
    if (staff.some((one) => !keepers.has(one)))
      throw accommodationError(
        "INVALID",
        "Yalnız çalışan bir kat görevlisi seçilir.",
        "staff"
      );
  };
  const cleaning = (room: string): TaskRow[] =>
    keeping.openOf(room).filter(({ kind }) => kind !== "fault");

  return {
    ...bridge(LOST_ITEM, lostItemRecord(world)),
    ...operationTable(operations, "housekeeping", {
      "housekeeping.board": operation({
        input: z.object({
          search: z.string().default(""),
          limit: z.number().int().min(1).optional(),
        }),
        // Every room, whatever the list's limit: the board is walked, not paged.
        run: ({ search }) => {
          const words = searchText(search).split(" ").filter(Boolean);
          const rows = boardOf(world).filter((row) => {
            const text = searchText(
              [row.title, row.guest, row.arrival, row.staff_name]
                .filter(Boolean)
                .join(" ")
            );
            return words.every((word) => text.includes(word));
          });
          return { rows, total: rows.length };
        },
      }),
      "housekeeping.setStatus": operation({
        input: z.object({
          rooms: z.array(id).min(1, "Oda seçin.").max(1_000),
          status: z.enum(["clean", "dirty", "inspect"], {
            error: "Durumu seçin.",
          }),
        }),
        undo: "Oda durumu değişti",
        run: ({ rooms, status }) => {
          for (const room of rooms) keeping.setState(needRoom(room), status);
        },
      }),
      // The morning's list: the program writes it at six, or as it opens.
      "housekeeping.plan": operation({
        input: nothing,
        write: true,
        run: () => ({ tasks: keeping.isOn() ? keeping.plan() : 0 }),
      }),
      "housekeeping.distribute": operation({
        input: z.object({
          staff: z.array(id).min(1, "En az bir görevli seçin.").max(100),
          /** Those already given out are shared again too. */
          again: z.boolean().default(false),
        }),
        undo: "Görevler dağıtıldı",
        run: ({ again, staff }) => {
          refuseOther(staff);
          const open = boardOf(world).flatMap(({ id: room }) => cleaning(room));
          const left = open.filter((task) => again || task.staff_id === null);
          const shares = shareTasks(
            left.map(({ id: task }) => task),
            staff.map((one) => ({
              id: one,
              has: again
                ? 0
                : open.filter(({ staff_id: given }) => given === one).length,
            }))
          );
          for (const task of left)
            keeping.assign(task, shares.get(task.id) as string);
          return { assigned: left.length };
        },
      }),
      "housekeeping.assign": operation({
        input: z.object({ room: id, staff: id.nullable() }),
        undo: "Görevli değişti",
        run: ({ room, staff }) => {
          if (staff !== null) refuseOther([staff]);
          const open = keeping.openOf(needRoom(room));
          if (open.length === 0)
            throw accommodationError(
              "WRONG_STATUS",
              "Bu odada bekleyen görev yok.",
              "staff"
            );
          for (const task of open) keeping.assign(task, staff);
        },
      }),
      "housekeeping.fault": operation({
        input: z.object({
          room: id,
          note: reason,
          /** The day the room is sold again; null: it stays on sale. */
          until: day.nullable().default(null),
        }),
        undo: "Arıza yazıldı",
        run: ({ note, room, until }) => {
          keeping.fault(needRoom(room), note, until);
        },
      }),
      "housekeeping.lostItem.close": operation({
        input: z
          .object({
            item: id,
            outcome: z.enum(["returned", "disposed"]),
            to: z.string().trim().max(120).default(""),
          })
          .superRefine(({ outcome, to }, context) => {
            if (outcome === "returned" && to.length < 3)
              context.addIssue({
                code: "custom",
                path: ["to"],
                message: "Teslim alanın adını yazın.",
              });
          }),
        undo: "Kayıp eşya kapandı",
        run: ({ item, outcome, to }) => {
          const row = items.get(item) as
            { version: number; status: string } | null | undefined;
          if (row === null || row === undefined)
            throw accommodationError("NOT_FOUND", "Kayıp eşya bulunamadı.");
          if (row.status !== "stored")
            throw accommodationError("WRONG_STATUS", "Bu kayıt kapanmış.");
          items.update(item, row.version, {
            status: outcome,
            returned_to: outcome === "returned" ? to : "",
            closed_on: clock.today(),
          });
        },
      }),
    }),
  };
};

export type { BoardRow };
export { boardOf, housekeepingModule };
