import { createPeriodLockGuard } from "@handijitcom/access/sqlite";
import type { DataHost } from "@handijitcom/data/node";
import type { AccommodationProgramDefinition } from "@handijitcom/engine-accommodation";
import { RECORDS } from "@handijitcom/engine-accommodation";
import { createEngineDataHost } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { createBookings } from "./bookings";
import { ACCOMMODATION_MIGRATION_CHAIN } from "./chain";
import { createFolios } from "./folios";
import { createHousekeeping } from "./housekeeping";
import { createInvoicing } from "./invoicing";
import { attachmentsModule } from "./modules/attachments";
import { agencyModule } from "./modules/agency";
import { billingModule } from "./modules/billing";
import { bookingsModule } from "./modules/bookings";
import { channelsModule } from "./modules/channels";
import { coreModule } from "./modules/core";
import { dashboardModule } from "./modules/dashboard";
import { folioModule } from "./modules/folio";
import { createClosing } from "./closing";
import { messagingModule } from "./modules/messaging";
import { nightauditModule } from "./modules/nightaudit";
import { housekeepingModule } from "./modules/housekeeping";
import { partyModule } from "./modules/party";
import { pricingModule } from "./modules/pricing";
import { roomsModule } from "./modules/rooms";
import { sampleModule } from "./modules/sample";
import type { SampleExtra } from "./sample";
import { shellModule } from "./modules/shell";
import { staffModule } from "./modules/staff";
import { staysModule } from "./modules/stays";
import { transferModule } from "./modules/transfer";
import { registerOutputs } from "./outputs";
import { createPayments } from "./payments";
import { createReturns } from "./returns";
import { ENGINE } from "./schema";
import { createWorld } from "./world";
import type { AccommodationWorld } from "./world";
import { createWriteLock, ROW_LOCKS } from "./write-lock";
import type { RowLocks } from "./write-lock";

type AccommodationDataHostOptions = {
  readonly program: AccommodationProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()` of `@handijitcom/print/node`). */
  readonly stylesheet: string;
  /** The sector's data part: its `paket_` tables, its operations and its sample. */
  readonly sector?: {
    readonly modules?: readonly EngineModule[];
    readonly operations?: (world: AccommodationWorld) => OperationTable;
    readonly sample?: SampleScript<SampleExtra>;
    /** The rows of its own tables that may not change any more. */
    readonly locks?: RowLocks;
  };
  /** The clock in milliseconds; default `Date.now()`. */
  readonly now?: () => number;
};

/** The day a closed day holds, by table: what was served on it, and the money that moved. */
const DATED_TABLES = {
  accommodation_folio_line: "business_date",
  treasury_movement: "date",
} as const;

const NO_SAMPLE: SampleScript<SampleExtra> = () => undefined;

/** The data process's host of a program on the engine, over `data.sqlite`. */
const createAccommodationDataHost = ({
  program,
  stylesheet,
  sector = {},
  now,
}: AccommodationDataHostOptions): DataHost =>
  createEngineDataHost({
    engine: ENGINE,
    databaseFile: "data.sqlite",
    modules: ACCOMMODATION_MIGRATION_CHAIN,
    records: RECORDS,
    isModuleOn: program.isModuleOn,
    text: program.text,
    beforeWrite: (db) => {
      const refuseRow = createWriteLock({ ...ROW_LOCKS, ...sector.locks });
      const refuseDay = createPeriodLockGuard(db, { tables: DATED_TABLES });
      return (event) => {
        refuseRow(event);
        refuseDay(event);
      };
    },
    ...(now === undefined ? {} : { now }),
    ...(sector.modules === undefined
      ? {}
      : { sector: { modules: sector.modules } }),
    operations: (engine) => {
      const world = createWorld(engine, { program, stylesheet });
      const bookings = createBookings(world);
      const folios = createFolios(world, bookings);
      const invoicing = createInvoicing(world, folios);
      const payments = createPayments(world, folios);
      const keeping = createHousekeeping(world);
      const returns = createReturns(world, bookings, { folios, invoicing });
      const money = { folios, invoicing, payments, returns };
      const closing = createClosing(world);
      const operations = {
        ...coreModule(world),
        ...partyModule(world),
        ...attachmentsModule(world),
        ...roomsModule(world),
        ...pricingModule(world),
        ...agencyModule(world),
        ...billingModule(world, money),
        ...bookingsModule(world, bookings, folios, returns),
        ...channelsModule(world, bookings),
        ...folioModule(world, money),
        ...staysModule(world, bookings, money, keeping),
        ...staffModule(world),
        ...housekeepingModule(world, keeping),
        ...nightauditModule(world, closing),
        ...shellModule(world),
        ...messagingModule(world),
        ...dashboardModule(world, keeping, closing),
        ...transferModule(world),
        ...sampleModule(
          world,
          sector.sample ?? NO_SAMPLE,
          folios,
          keeping,
          closing
        ),
        ...sector.operations?.(world),
      };
      registerOutputs(world, bookings, folios, closing);
      world.services.invoices.ensureSeries();
      world.outputs.install();
      return operations;
    },
  });

export type { AccommodationDataHostOptions };
export { createAccommodationDataHost };
