import { EngineError } from "@handijitcom/engine-kit";
import { expect, it } from "vitest";

import { refusalOf } from "../../lib/sqlite/refusal";

it("answers a refusal, and hides no fault of the program", () => {
  const refusal = new EngineError("Olmaz.", "BLOCKED");
  expect(refusalOf(() => undefined)).toBeNull();
  expect(
    refusalOf(() => {
      throw refusal;
    })
  ).toBe(refusal);
  expect(() =>
    refusalOf(() => {
      throw new TypeError("fault");
    })
  ).toThrow("fault");
});
