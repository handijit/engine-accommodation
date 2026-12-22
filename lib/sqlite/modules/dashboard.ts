import { hasAgencies } from "@handijitcom/engine-accommodation";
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
    "dashboard.today": operation({
      input: nothing,
      run: () => readToday(world, keeping, closing),
    }),
  });
};

export { dashboardModule };
