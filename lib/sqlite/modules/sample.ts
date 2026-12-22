import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { ACCOMMODATION_MIGRATION_CHAIN } from "../chain";
import type { AccommodationWorld } from "../world";

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  { clock, data, operations, ops, undo }: AccommodationWorld,
  script: SampleScript
): OperationTable =>
  sampleOps(operations, {
    data,
    script,
    ops,
    registry: moduleTables(ACCOMMODATION_MIGRATION_CHAIN),
    clock,
    undo,
  });

export { sampleModule };
