import type { RecordDefinition } from "@handijitcom/engine-kit";

import { CONTRACT } from "./records/agency";
import { BOOKING, BOOKING_ROOM } from "./records/bookings";
import { INVOICE, PAYMENT } from "./records/billing";
import { CHANNEL } from "./records/channels";
import { FOLIO_RECORD } from "./records/folio";
import { LOST_ITEM } from "./records/housekeeping";
import { GUEST } from "./records/party";
import { EXTRA, PRICE } from "./records/pricing";
import { BLOCK, ROOM, ROOM_TYPE } from "./records/rooms";
import { EMPLOYEE } from "./records/staff";
import { NOTICE, OCCUPANT } from "./records/stays";

/** The records engine-kit keeps itself (their tables come from the definition). */
const RECORDS: readonly RecordDefinition[] = Object.freeze([]);

/** The records a domain package or the engine's own service keeps (`serviceRecordOps`). */
const SERVICE_RECORDS: readonly RecordDefinition[] = Object.freeze([
  GUEST,
  ROOM_TYPE,
  ROOM,
  BLOCK,
  EXTRA,
  PRICE,
  CONTRACT,
  BOOKING,
  BOOKING_ROOM,
  CHANNEL,
  FOLIO_RECORD,
  PAYMENT,
  INVOICE,
  OCCUPANT,
  NOTICE,
  EMPLOYEE,
  LOST_ITEM,
] as unknown as readonly RecordDefinition[]);

/** Every record, in the order the export and the import list them. */
const ALL_RECORDS: readonly RecordDefinition[] = Object.freeze([
  ...RECORDS,
  ...SERVICE_RECORDS,
]);

/** Whether a record goes into the Excel export; one that declares no columns stays out. */
const isExported = (record: Pick<RecordDefinition, "export">): boolean =>
  typeof record.export === "object";

/** Whether a spreadsheet can bring the record in. */
const isImported = (record: Pick<RecordDefinition, "import">): boolean =>
  typeof record.import === "object";

export { ALL_RECORDS, isExported, isImported, RECORDS, SERVICE_RECORDS };
