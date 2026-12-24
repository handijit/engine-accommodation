// An operation that is a write and does not say so runs outside a transaction: a fault or a power cut
// halfway leaves a part of it in the file.
import type * as EngineKit from "@handijitcom/engine-kit/sqlite";
import { ACCOMMODATION_OPERATIONS } from "@handijitcom/engine-accommodation";
import { expect, it, vi } from "vitest";

import { smallHotel } from "../support/house";

const { specs } = vi.hoisted(() => ({
  specs: new Map<string, EngineKit.AnyOperationSpec>(),
}));
vi.mock("@handijitcom/engine-kit/sqlite", async (load) => {
  const kit = await load<typeof EngineKit>();
  return {
    ...kit,
    operationTable: (...given: Parameters<typeof kit.operationTable>) => {
      for (const [channel, spec] of Object.entries(given[2]))
        specs.set(channel, spec);
      return kit.operationTable(...given);
    },
  };
});

it("runs every operation the list calls a write in one transaction", () => {
  smallHotel();
  const writes = Object.entries(ACCOMMODATION_OPERATIONS)
    .filter(([channel, access]) => access === "write" && specs.has(channel))
    .map(([channel]) => channel);
  expect(writes.length).toBeGreaterThan(15);
  expect(
    writes.filter((channel) => {
      const { undo, write } = specs.get(channel) as EngineKit.AnyOperationSpec;
      return undo === undefined && write !== true;
    })
  ).toEqual([]);
});
