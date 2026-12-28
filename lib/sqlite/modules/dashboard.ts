import { barLists, hasAgencies } from "@handijitcom/engine-accommodation";
import type { BarFigure } from "@handijitcom/engine-accommodation";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { reportOutput } from "@handijitcom/report/print";
import {
  createReportOperations,
  registerReportFunctions,
} from "@handijitcom/report/sqlite";

import type { Closing } from "../closing";
import type { Housekeeping } from "../housekeeping";
import { nothing } from "../input";
import { cashAndBank } from "../money";
import { accommodationReports, REPORT_GROUPS } from "../reports";
import { readToday } from "../today";
import type { AccommodationWorld } from "../world";

/** `dashboard`: Bugün, and Raporlar, each report as a page, a printout and an Excel file. */
const dashboardModule = (
  world: AccommodationWorld,
  keeping: Pick<Housekeeping, "isOn">,
  closing: Pick<Closing, "waiting">
): OperationTable => {
  const { clock, db, operations, outputs, program, setting } = world;
  const definitions = accommodationReports(world);
  registerReportFunctions(db.raw);
  const reports = createReportOperations({
    db: db.raw,
    // Only a hotel sells through agencies.
    definitions: () =>
      definitions.filter(
        ({ group }) =>
          group !== "agency" || hasAgencies(setting("core.businessType"))
      ),
    groups: REPORT_GROUPS,
    isModuleOn: program.isModuleOn,
    today: clock.today,
    now: clock.now,
  });
  outputs.register(reportOutput(reports));
  return operationTable(operations, "dashboard", {
    ...reports.operations,
    /** What the bottom bar says: as many rooms as the list it opens has, and the house's money. */
    "dashboard.bar": operation({
      input: nothing,
      run: (): Readonly<Record<BarFigure, number>> => {
        const { party, treasury } = world.services;
        const rooms = barLists(clock.today());
        const count = (id: keyof typeof rooms): number => {
          const { filters, record } = rooms[id];
          return world.record(record.id).list({
            search: "",
            filters,
            sort: record.list.defaultSort,
            offset: 0,
            limit: 1,
          }).total;
        };
        return {
          occupied: count("occupied"),
          arriving: count("arriving"),
          leaving: count("leaving"),
          receivable: party.ledger.receivables().amount,
          ...cashAndBank(treasury),
        };
      },
    }),
    "dashboard.today": operation({
      input: nothing,
      run: () => readToday(world, keeping, closing),
    }),
  });
};

export { dashboardModule };
