import { ACCOMMODATION_SAMPLE } from "@handijitcom/engine-accommodation/sqlite";
import { describe, expect, it } from "vitest";

import { openHouse } from "../support/house";
import type { House } from "../support/house";

const count = (house: House, record: string, filters = {}): number =>
  house.list(record, { filters }).total;
const WRITTEN = [
  "rooms.room",
  "rooms.block",
  "bookings.booking",
  "stays.guest",
  "stays.notice",
];
const open = (): House =>
  openHouse({ sector: { sample: ACCOMMODATION_SAMPLE } });

describe("the sample (engine document section 10)", { timeout: 60_000 }, () => {
  it("fills a hotel's screens, and goes away without a trace", () => {
    const house = open();
    house.call("sample.load");
    expect(count(house, "rooms.room")).toBe(24);
    expect(count(house, "rooms.room-type")).toBe(4);
    expect(count(house, "bookings.booking")).toBe(60);
    const states = ["checked_out", "in_house", "cancelled", "no_show"];
    expect(
      states.map((state) =>
        count(house, "bookings.booking", { state: [state] })
      )
    ).toEqual([30, 10, 2, 1]);
    const { figures, items } = house.today();
    // With the one awaited since yesterday, and the one who should have left.
    expect(figures).toMatchObject({ arrivals: 5, departures: 3 });
    expect(new Set(items.map(({ group }) => group))).toEqual(
      new Set(["expired", "late-arrival", "overstay", "unassigned"])
    );
    house.call("sample.clear");
    for (const record of [...WRITTEN, "rooms.room-type"])
      expect(count(house, record)).toBe(0);
  });

  it("gives a guesthouse the same rooms by their names", () => {
    const house = open();
    house.call("core.businessType.apply", { businessType: "guesthouse" });
    house.call("sample.load");
    expect(count(house, "rooms.room")).toBe(24);
    expect(count(house, "bookings.booking")).toBe(60);
    expect(
      house.today().items.some(({ group }) => group === "unassigned")
    ).toBe(false);
    house.call("sample.clear");
    for (const record of WRITTEN) expect(count(house, record)).toBe(0);
  });
});
