// S12c: the list of 60,000 invoices by each of its filters and orders.
// Run by hand (`VOLUME=1 npx vitest run volume-invoices`).
import { performance } from "node:perf_hooks";

import { documentFields } from "@handijitcom/domain-commercial-document";
import { foldTurkish } from "@handijitcom/tr";
import { expect, it } from "vitest";

import { INVOICE } from "../../lib/shared/records/billing";
import { copier } from "../support/copier";
import { on, smallHotel } from "../support/house";
import type { Row } from "../support/house";

const INVOICES = Number(process.env["VOLUME_INVOICES"] ?? 60_000);
const DAYS = 1_095;
const LIMIT = 300;
const NAMES = ["Yıldız İnşaat", "Çınar Gıda", "Şahin Ltd.", "Ilgaz Turizm"];

it.runIf(process.env["VOLUME"] === "1")(
  "answers the invoices at once by every filter and order",
  { timeout: 1_800_000 },
  () => {
    const house = smallHotel();
    const draft = (room: Row): Row => {
      const booking = house.book([house.want(house.standard, 0, 1)]);
      const stay = house.checkIn(booking, room);
      return house.checkOut([stay], { withInvoice: true }).invoices[0] as Row;
    };
    const { id: model, version } = draft(house.rooms[0]);
    house.call("billing.invoice.issue", { invoice: model, version });
    // A draft among them all: what is looked for is rare.
    draft(house.rooms[1]);
    const { data } = house.engine();
    const { db } = data;
    const only = (table: string): string =>
      (
        db
          .prepare(`SELECT id FROM ${table} WHERE document_id = ?`)
          .get(model) as { id: string }
      ).id;
    const write = {
      document: copier(db, "commercialdocument_document", model),
      line: copier(
        db,
        "commercialdocument_line",
        only("commercialdocument_line")
      ),
      tax: copier(db, "commercialdocument_tax", only("commercialdocument_tax")),
    };
    for (let from = 0; from < INVOICES; from += 1_000)
      data.transaction(() => {
        for (let no = from; no < Math.min(from + 1_000, INVOICES); no += 1) {
          const date = on(-1 - Math.floor((no * DAYS) / INVOICES));
          const name = `${NAMES[no % NAMES.length] as string} ${String(no % 977)}`;
          const id = write.document({
            number: `ESK${date.slice(0, 4)}${String(no).padStart(9, "0")}`,
            date,
            created_at: `${date}T12:00:00.000Z`,
            party_name: name,
            search: foldTurkish(name),
          });
          write.line({ document_id: id });
          write.tax({ document_id: id });
        }
      });

    const slow: string[] = [];
    const measure = (name: string, input: object): void => {
      let own = 0;
      let total = 0;
      const once = (): number => {
        const began = performance.now();
        const before = process.cpuUsage();
        ({ total } = house.call<{ total: number }>("billing.invoice:list", {
          limit: 100,
          ...input,
        }));
        const { system, user } = process.cpuUsage(before);
        own = (system + user) / 1_000;
        return performance.now() - began;
      };
      const first = once();
      // What takes seconds is not asked six times.
      const taken = Array.from({ length: first > 10 * LIMIT ? 1 : 5 }, once);
      const middle = taken.toSorted((a, b) => a - b)[
        Math.floor(taken.length / 2)
      ] as number;
      if (middle > LIMIT) slow.push(name);
      process.stdout.write(
        `${name}: ${middle.toFixed(0)} ms (limit ${String(LIMIT)}, first ${first.toFixed(0)}, own ${own.toFixed(0)}, ${String(total)} found)${middle > LIMIT ? " RED" : ""}\n`
      );
    };
    const { list } = INVOICE;
    measure("invoices", {});
    measure("invoices of a name", { search: "çınar 5" });
    measure("invoices of nobody", { search: "qqqq" });
    for (const { field, sortable } of list.columns)
      if (sortable !== false)
        for (const direction of ["asc", "desc"])
          measure(`invoices by ${field}, ${direction}`, {
            sort: { field, direction },
          });
    const fields: Readonly<Record<string, unknown>> = documentFields();
    for (const { field, id, kind } of list.filters ?? []) {
      const { options = [] } =
        (fields[field] as {
          options?: readonly { value: string }[];
        }) ?? {};
      const asked: readonly unknown[] =
        kind === "boolean"
          ? [true, false]
          : kind === "choice"
            ? options.map(({ value }) => [value])
            : [
                { from: "2024-03-01", to: "2024-03-01" },
                { from: "2024-01-01", to: "2025-12-31" },
              ];
      for (const value of asked)
        for (const sort of ["date", "party_name"])
          measure(`invoices, ${id} ${JSON.stringify(value)}, by ${sort}`, {
            filters: { [id]: value },
            sort: { field: sort, direction: "asc" },
          });
    }
    expect(slow).toEqual([]);
  }
);
