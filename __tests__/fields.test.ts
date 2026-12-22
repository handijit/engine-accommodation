// What a record keeps, a screen asks for: a field no dialog names could only be written by an
// import.
import { ALL_RECORDS } from "@handijitcom/engine-accommodation";
import { auditRecordFields } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

const PAGES = import.meta.glob<string>(
  // The dialogs of the records take their fields from the forms.
  ["../lib/react/**/*.{ts,tsx}", "../lib/shared/forms.ts"],
  { query: "?raw", import: "default", eager: true }
);

it("asks for every field a record keeps", () => {
  expect(Object.keys(PAGES).length).toBeGreaterThan(0);
  expect(
    auditRecordFields({
      records: ALL_RECORDS,
      pages: PAGES,
      // A price's season is its row of the list; its nights are the season's own rule.
      elsewhere: ["season_price.season", "season_price.min_nights"],
    })
  ).toEqual([]);
});
