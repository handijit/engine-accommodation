/// <reference types="vite/client" />
// Main passes on only the channels of the list; the engine's other tests call the data process
// directly and would not see one left out.
import {
  ACCOMMODATION_CHANNELS,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-accommodation";
import { auditEngineChannels } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

import { openHouse } from "./support/house";

it("lists every operation of the data process, and the screens call only listed ones", () => {
  const { engine } = openHouse();
  expect(
    auditEngineChannels({
      channels: ACCOMMODATION_CHANNELS,
      operations: engine().ops,
      pages: import.meta.glob<string>("../lib/react/**/*.{ts,tsx}", {
        query: "?raw",
        import: "default",
        eager: true,
      }),
      names: Object.keys(SETTING_DEFAULTS),
    })
  ).toEqual([]);
});
