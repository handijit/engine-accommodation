import { firstRunOps, searchOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SearchSource,
} from "@handijitcom/engine-kit/sqlite";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import {
  ALL_RECORDS,
  BOOKING,
  BOOKING_STATES,
  GUEST,
  ROOM,
} from "@handijitcom/engine-accommodation";
import { formatPhoneInput } from "@handijitcom/tr";

import type { AccommodationWorld } from "../world";

/** A choice's value in the user's words. */
const labelOf = (
  options: readonly { readonly value: string; readonly label: string }[],
  value: unknown
): string =>
  (options.find((option) => option.value === value) as { label: string }).label;

/** A day as it is written: `22.12.2026`. */
const shownDay = (day: string): string => day.split("-").reverse().join(".");

/** `shell`: the first start and the search in the top bar. */
const shellModule = (world: AccommodationWorld): OperationTable => {
  const { data, operations, program, settings } = world;
  const source = (
    record: { readonly id: string; readonly module: string },
    order: string,
    hit: (row: RecordServiceRow) => { title: string; subtitle: string },
    direction: "asc" | "desc" = "asc"
  ): SearchSource => ({
    module: record.module,
    find: (text, limit) =>
      world
        .record(record.id)
        .list({
          search: text,
          filters: {},
          sort: { field: order, direction },
          offset: 0,
          limit,
          // Nobody sees how many there are in all.
          countLimit: limit,
        })
        .rows.map((row) => ({ kind: record.id, id: row.id, ...hit(row) })),
  });
  return {
    ...firstRunOps(operations, {
      data,
      settings,
      hasRecords: () =>
        ALL_RECORDS.some(
          (record) =>
            program.isModuleOn(record.module) &&
            world.record(record.id).list({
              search: "",
              filters: {},
              sort: record.list.defaultSort,
              offset: 0,
              limit: 1,
            }).total > 0
        ),
    }),
    ...searchOps(operations, {
      sources: [
        source(ROOM, "code", (row) => ({
          title: row["title"] as string,
          subtitle: row["type_name"] as string,
        })),
        source(GUEST, "name", (row) => ({
          title: row["name"] as string,
          subtitle: formatPhoneInput(row["phone"]),
        })),
        // The newest first: a name comes back year after year.
        source(
          BOOKING,
          "arrival_on",
          (row) => ({
            title: row["title"] as string,
            subtitle: `${shownDay(row["arrival_on"] as string)} · ${labelOf(BOOKING_STATES, row["state"])}`,
          }),
          "desc"
        ),
      ],
    }),
  };
};

export { shellModule };
