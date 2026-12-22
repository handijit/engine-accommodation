import { createStore } from "@handijitcom/data/sqlite";
import {
  accommodationError,
  BLOCK,
  isHousekept,
  taskOf,
} from "@handijitcom/engine-accommodation";
import type { RoomState, RoomTask } from "@handijitcom/engine-accommodation";

import { ACCOMMODATION_TABLE } from "./schema";
import type { AccommodationWorld } from "./world";

type TaskRow = {
  readonly id: string;
  readonly version: number;
  readonly room_id: string;
  readonly business_date: string;
  readonly kind: RoomTask;
  readonly staff_id: string | null;
  readonly status: "cancelled" | "done" | "open";
  readonly note: string;
};
type StatusRow = {
  readonly id: string;
  readonly version: number;
  readonly status: RoomState;
};
type BlockRow = {
  readonly id: string;
  readonly version: number;
  readonly starts_on: string;
  readonly ends_on: string;
};

/** What closes the nights a broken room is not sold (`accommodation_room_block.source_type`). */
const FAULT = "accommodation.hk_task";

/** The rooms' keeping: how each stands, and what is to be done in it. */
type Housekeeping = {
  /** Whether the house has its rooms kept here; a guesthouse has not. */
  readonly isOn: () => boolean;
  readonly stateOf: (room: string) => RoomState;
  /** The open tasks of a room, the oldest first. */
  readonly openOf: (room: string) => readonly TaskRow[];
  readonly assign: (task: TaskRow, staff: string | null) => void;
  /** Writes how a room stands, and closes or opens what that asks for. */
  readonly setState: (
    room: string,
    state: Exclude<RoomState, "out_of_order">
  ) => void;
  /** A guest gave the room back. */
  readonly vacated: (room: string) => void;
  /** Something is broken; not sold until a day when one is given. */
  readonly fault: (room: string, note: string, until: string | null) => void;
  /** The day's tasks, once each; answers how many it wrote. */
  readonly plan: () => number;
};

const createHousekeeping = (world: AccommodationWorld): Housekeeping => {
  const { clock, data, program, setting } = world;
  const states = createStore(data, ACCOMMODATION_TABLE.hk_status);
  const tasks = createStore(data, ACCOMMODATION_TABLE.hk_task);
  const blocks = createStore(data, ACCOMMODATION_TABLE.room_block);
  const at = (): string => new Date(clock.now()).toISOString();

  const kept = (room: string): StatusRow | undefined =>
    states.list({ where: "room_id = ?", params: [room] })[0] as
      StatusRow | undefined;
  const stateOf = (room: string): RoomState => kept(room)?.status ?? "clean";
  const write = (room: string, status: RoomState): void => {
    const row = kept(room);
    if (row === undefined)
      states.insert({ room_id: room, status, changed_at: at() });
    else if (row.status !== status)
      states.update(row.id, row.version, { status, changed_at: at() });
  };
  const openOf = (room: string): TaskRow[] =>
    tasks.list({
      where: "room_id = ? AND status = 'open'",
      params: [room],
      orderBy: "business_date, id",
    }) as TaskRow[];
  /** Closes a room's open tasks of these kinds. */
  const close = (
    room: string,
    kinds: readonly RoomTask[],
    status: "cancelled" | "done"
  ): void => {
    for (const task of openOf(room))
      if (kinds.includes(task.kind))
        tasks.update(task.id, task.version, {
          status,
          done_at: status === "done" ? at() : null,
        });
  };
  /** Opens today's task of a kind, or again the one that was closed; answers its id. */
  const open = (room: string, kind: RoomTask, note = ""): string => {
    const [task] = tasks.list({
      where: "room_id = ? AND business_date = ? AND kind = ?",
      params: [room, clock.today(), kind],
    }) as TaskRow[];
    if (task === undefined)
      return tasks.insert({
        room_id: room,
        business_date: clock.today(),
        kind,
        status: "open",
        note,
      })["id"] as string;
    if (task.status !== "open")
      tasks.update(task.id, task.version, {
        status: "open",
        done_at: null,
        note,
      });
    return task.id;
  };
  const isOccupied = (room: string): boolean =>
    data.db
      .prepare(
        "SELECT 1 FROM accommodation_stay WHERE room_id = ? AND left_on IS NULL AND deleted_at IS NULL"
      )
      .get(room) !== undefined;
  /** The fault is mended: the room is sold again from today. */
  const mend = (room: string): void => {
    const today = clock.today();
    for (const { id } of openOf(room).filter(({ kind }) => kind === "fault"))
      for (const block of blocks.list({
        where: "source_type = ? AND source_id = ? AND ends_on > ?",
        params: [FAULT, id, today],
      }) as BlockRow[])
        if (block.starts_on < today)
          blocks.update(block.id, block.version, { ends_on: today });
        else blocks.remove(block.id, block.version);
    close(room, ["fault"], "done");
  };

  return {
    isOn: () =>
      program.isModuleOn("housekeeping") &&
      isHousekept(setting<string>("core.businessType")),
    stateOf,
    openOf,
    assign: (task, staff) => {
      if (task.staff_id !== staff)
        tasks.update(task.id, task.version, { staff_id: staff });
    },
    setState: (room, state) => {
      if (stateOf(room) === "out_of_order") mend(room);
      write(room, state);
      if (state === "dirty") {
        close(room, ["inspect"], "cancelled");
        if (openOf(room).length === 0)
          open(room, isOccupied(room) ? "stayover" : "departure");
        return;
      }
      close(room, ["departure", "stayover"], "done");
      if (state === "inspect") open(room, "inspect");
      else close(room, ["inspect"], "done");
    },
    vacated: (room) => {
      // A broken room stays broken: it is cleaned when it is mended.
      if (stateOf(room) === "out_of_order") return;
      close(room, ["stayover", "inspect"], "cancelled");
      write(room, "dirty");
      open(room, "departure");
    },
    fault: (room, note, until) => {
      const today = clock.today();
      if (stateOf(room) === "out_of_order")
        throw accommodationError(
          "WRONG_STATUS",
          "Bu odanın açık arıza kaydı var; önce onu kapatın.",
          "room"
        );
      if (until !== null && until <= today)
        throw accommodationError(
          "INVALID",
          "Yeniden açılış bugünden sonra olmalı.",
          "until"
        );
      close(room, ["departure", "stayover", "inspect"], "cancelled");
      write(room, "out_of_order");
      const task = open(room, "fault", note);
      if (until === null) return;
      const id = world.record(BLOCK.id).save(
        {
          id: null,
          version: null,
          values: {
            room,
            starts_on: today,
            ends_on: until,
            block_kind: "out_of_order",
            reason: note,
          },
        },
        null
      );
      const { version } = blocks.get(id) as BlockRow;
      blocks.update(id, version, { source_type: FAULT, source_id: task });
    },
    plan: () => {
      const today = clock.today();
      // What was left undone goes on in the new day's task, not beside it.
      const late = tasks.list({
        where: "status = 'open' AND kind <> 'fault' AND business_date < ?",
        params: [today],
      }) as TaskRow[];
      for (const { id, version } of late)
        tasks.update(id, version, { status: "cancelled" });
      const rooms = data.db
        .prepare(
          `SELECT m.id AS id, COALESCE(h.status, 'clean') AS state, r.departure_on AS departureOn,
             t.kind AS planned
           FROM accommodation_room m
           LEFT JOIN accommodation_hk_status h ON h.room_id = m.id AND h.deleted_at IS NULL
           LEFT JOIN accommodation_stay s ON s.room_id = m.id AND s.left_on IS NULL
             AND s.deleted_at IS NULL AND s.night_from < ?1
           LEFT JOIN accommodation_booking_room r ON r.id = s.booking_room_id
           LEFT JOIN accommodation_hk_task t ON t.room_id = m.id AND t.business_date = ?1
             AND t.kind <> 'fault' AND t.deleted_at IS NULL
           WHERE m.deleted_at IS NULL GROUP BY m.id ORDER BY m.code_key`
        )
        .all(today) as {
        readonly id: string;
        readonly state: RoomState;
        readonly departureOn: string | null;
        readonly planned: string | null;
      }[];
      let written = 0;
      for (const { departureOn, id, planned, state } of rooms) {
        const kind = taskOf(
          { state, slept: departureOn === null ? null : { departureOn } },
          today
        );
        if (kind === null || planned !== null) continue;
        open(id, kind);
        // A guest slept in it.
        if (departureOn !== null) write(id, "dirty");
        written += 1;
      }
      return written;
    },
  };
};

export type { Housekeeping, TaskRow };
export { createHousekeeping, FAULT };
