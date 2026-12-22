import { SAMPLE_CHANNELS } from "@handijitcom/engine-kit";
import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { ACCOMMODATION_MIGRATION_CHAIN } from "../chain";
import { FOLIO } from "../folios";
import type { Folios } from "../folios";
import type { Housekeeping } from "../housekeeping";
import type { SampleExtra } from "../sample";
import type { AccommodationWorld } from "../world";

const sampleOf = (table: string): string =>
  `(SELECT row_id FROM data_sample WHERE table_name = '${table}')`;
const DEBTS = `SELECT id FROM party_movement WHERE source_type = '${FOLIO}'
  AND source_id IN ${sampleOf("accommodation_folio")}`;
const OWN = `(SELECT row_id FROM data_sample WHERE table_name = 'party_movement' UNION ${DEBTS})`;
/**
 * What the nights wrote on the sample's accounts after it was loaded: the night, its tax and the
 * debt they come to. Nobody of the house did it, so it is the sample's too.
 */
const WRITTEN_BY_THE_NIGHT: Readonly<Record<string, string>> = {
  accommodation_folio_line: `SELECT id FROM accommodation_folio_line
    WHERE kind IN ('room','lodging_tax') AND folio_id IN ${sampleOf("accommodation_folio")}`,
  // The morning's tasks of its rooms, and how they stand.
  accommodation_hk_task: `SELECT id FROM accommodation_hk_task
    WHERE room_id IN ${sampleOf("accommodation_room")}`,
  accommodation_hk_status: `SELECT id FROM accommodation_hk_status
    WHERE room_id IN ${sampleOf("accommodation_room")}`,
  party_movement: DEBTS,
  party_item_due: `SELECT id FROM party_item_due WHERE movement_id IN (${DEBTS})`,
  party_allocation: `SELECT id FROM party_allocation WHERE debit_id IN ${OWN} AND credit_id IN ${OWN}`,
};

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  { clock, data, operations, ops, services, undo }: AccommodationWorld,
  script: SampleScript<SampleExtra>,
  folios: Folios,
  keeping: Housekeeping
): OperationTable => {
  const table = sampleOps(operations, {
    data,
    script: (call, context) => {
      script(call, context);
      // The nights of who is in are written with it, not by the coming night.
      folios.postHouse();
    },
    ops,
    registry: moduleTables(ACCOMMODATION_MIGRATION_CHAIN),
    clock,
    undo,
    extra: {
      isTillNew: () =>
        data.db.prepare("SELECT 1 FROM treasury_session LIMIT 1").get() ===
        undefined,
      isKept: keeping.isOn,
    },
    alsoCleared: () =>
      Object.fromEntries(
        Object.entries(WRITTEN_BY_THE_NIGHT).map(([name, sql]) => [
          name,
          (data.db.prepare(sql).all() as { id: string }[]).map(({ id }) => id),
        ])
      ),
    // A booking stays with its rooms, its guests and its accounts, an account with its invoice.
    keep: {
      parts: [
        ["accommodation_guest", "account_id"],
        ["accommodation_booking_room", "booking_id"],
        ["accommodation_stay", "booking_room_id"],
        ["accommodation_stay_guest", "stay_id"],
        ["accommodation_guest_notice", "stay_guest_id"],
        ["accommodation_folio", "booking_id"],
        ["accommodation_folio_line", "folio_id"],
        ["party_movement", "source_id"],
        ["commercialdocument_line", "origin_id"],
      ],
    },
    afterClear: () => {
      services.treasury.rebuildBalances();
      services.party.ledger.rebuildBalances();
    },
  });
  const load = table[SAMPLE_CHANNELS.load] as OperationTable[string];
  return {
    ...table,
    [SAMPLE_CHANNELS.load]: (input) =>
      data.transaction(() => {
        // The house's own nights that are over are its own, not the sample's.
        folios.postHouse();
        if (keeping.isOn()) keeping.plan();
        const answer = load(input);
        // The till, the bank and the POS it opened stay the house's: a day counted or money
        // taken on them after the sample is not the sample's to take away.
        data.db.exec(
          "DELETE FROM data_sample WHERE table_name IN ('treasury_account', 'treasury_balance')"
        );
        return answer;
      }),
  };
};

export { sampleModule };
