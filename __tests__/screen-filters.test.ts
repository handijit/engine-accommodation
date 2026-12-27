/// <reference types="vite/client" />
// A list a screen asks for by something its record does not know is refused, and a screen that shows
// only what arrived shows nothing: every filter written in the screens is one the lists take.
import { ALL_RECORDS } from "@handijitcom/engine-accommodation";
import { expect, it, test } from "vitest";

import { openHouse } from "./support/house";

const PAGES = import.meta.glob<string>("../lib/react/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The lists the screens ask for by name, with the names they are narrowed by. */
const asked = (): Set<string> => {
  const found = new Set<string>();
  for (const text of Object.values(PAGES))
    for (const [, channel, body] of [
      ...text.matchAll(
        /"([\w.-]+):list",\s*\{[^;]*?\bfilters: \{((?:[^{}]|\{[^{}]*\})*)\}/gu
      ),
      ...text.matchAll(
        /channel="([\w.-]+)"[^>]*?filters=\{\{((?:[^{}]|\{[^{}]*\})*)\}\}/gu
      ),
    ])
      for (const [, name] of (body as string)
        .replaceAll(/\[[^\]]*\]/gu, "")
        .matchAll(/(?:^|[,{])\s*(\w+)(?=\s*[:,]|\s*$)/gu))
        found.add(`${channel as string} ${name as string}`);
  return found;
};

it("takes every filter the screens send", () => {
  const known = new Map<string, readonly string[]>(
    ALL_RECORDS.map(({ channel = "", list }) => [
      channel,
      (list.filters ?? []).map(({ id }) => id),
    ])
  );
  const filters = [...asked()];
  expect(filters.length).toBeGreaterThan(8);
  expect(
    filters.filter((key) => {
      const [channel, name] = key.split(" ") as [string, string];
      return known.get(channel)?.includes(name) !== true;
    })
  ).toEqual([]);
});

const TODAY = "2026-12-22";
const DUE = { from: null, to: TODAY };
const NEWEST = { field: "arrival_on", direction: "desc" };

// As the screens send them, the ones whose channel or value comes from a variable among them.
test.each([
  ["bookings.booking", { state: ["option", "expired"] }],
  ["bookings.booking", { state: ["confirmed"] }],
  [
    "bookings.booking",
    {
      state: ["confirmed", "option", "expired"],
      arrival: { from: TODAY, to: TODAY },
    },
  ],
  ["bookings.booking", { state: ["cancelled", "no_show"] }, NEWEST],
  [
    "bookings.booking",
    { guest: ["018f3c1e-7a52-7c11-8d3a-5b6f0a1b2c3d"] },
    NEWEST,
  ],
  [
    "bookings.booking",
    { contract: ["018f3c1e-7a52-7c11-8d3a-5b6f0a1b2c3d"] },
    NEWEST,
  ],
  ["bookings.room", { state: ["active"], arrival: DUE }],
  ["bookings.room", { state: ["in_house"] }],
  [
    "bookings.room",
    { state: ["in_house"], departure: DUE },
    { field: "departure_on", direction: "asc" },
  ],
  [
    "folio.folio",
    { state: ["open"] },
    { field: "opened_on", direction: "desc" },
  ],
  [
    "folio.folio",
    { state: ["waiting", "overdue", "paid"] },
    { field: "opened_on", direction: "desc" },
  ],
  ["stays.notice", { open: true }],
  ["housekeeping.lost-item", { state: ["stored"] }],
  ["housekeeping.lost-item", { state: ["returned", "disposed"] }],
  ["party.account", { kind: ["guest"] }],
  ["party.account", { kind: ["company"] }],
  ["party.account", { kind: ["agency"] }],
  ["party.account", { blacklisted: true }],
  ["agency.contract", { account: ["018f3c1e-7a52-7c11-8d3a-5b6f0a1b2c3d"] }],
  [
    "agency.contract",
    { state: ["active"] },
    { field: "starts_on", direction: "desc" },
  ],
  ["staff.employee", { active: true }],
  ["staff.employee", { active: false }],
  ["pricing.extra", { active: true }],
  ["rooms.room", { sellable: true }],
  ["rooms.room-type", { active: true }],
  ["channels.channel", { active: true }],
])("%s answers a screen that asks %j", (channel, filters, sort?: unknown) => {
  const { world } = openHouse();
  expect(
    world.answer(`${channel}:list`, {
      filters,
      ...(sort === undefined ? {} : { sort }),
    })
  ).toHaveProperty("rows");
});
