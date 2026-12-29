// Every form of the engine is app-kit's WriteFormDialog: what is typed in it is not lost.
import { auditDialogs } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

const PAGES = import.meta.glob<string>("../lib/react/**/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

it("has no dialog that drops what is typed without a question", () => {
  expect(Object.keys(PAGES).length).toBeGreaterThan(0);
  // Nothing is entered in it: the days and the party a caller asks about.
  const reads = ["booking/ask.tsx"];
  expect(auditDialogs({ pages: PAGES, reads })).toEqual([]);
});

// `useUnsavedWork` alone asks only at the window's close: the menu and Back would drop the draft.
it("asks before a screen of its own drops a draft", () => {
  expect(
    Object.entries(PAGES).flatMap(([path, source]) =>
      source.includes("useUnsavedWork") ? [path] : []
    )
  ).toEqual([]);
});

// `OpenedTable` draws the link in the row; a bare table's rows would open without saying so.
it("draws every table whose rows open something with the link in the row", () => {
  expect(
    Object.entries(PAGES).flatMap(([path, source]) =>
      source
        .split("<DataTable")
        .slice(1)
        .some((table) => /^[^/]*?onRowActivate/.test(table)) &&
      !source.includes("RecordLink")
        ? [path]
        : []
    )
  ).toEqual([]);
});
