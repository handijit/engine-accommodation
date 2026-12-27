// A form waits for what it reads, so a read the engine refuses would keep it closed for good: each
// is asked here as the screens ask it, of the sample's house.
import { ACCOMMODATION_SAMPLE } from "@handijitcom/engine-accommodation/sqlite";
import { expect, it } from "vitest";

import { DAY, on, openHouse } from "./support/house";

it("answers everything the forms wait for", { timeout: 60_000 }, () => {
  const house = openHouse({ sector: { sample: ACCOMMODATION_SAMPLE } });
  house.call("sample.load");
  const first = (channel: string, filters = {}) => {
    const [row] = house.list(channel, { filters, limit: 1 }).rows;
    if (row === undefined) throw new Error(`The sample has no ${channel}`);
    return row;
  };
  const coming = first("bookings.room", { state: ["active"] });
  const inside = first("bookings.room", { state: ["in_house"] });
  const contract = first("agency.contract", { state: ["active"] });
  const type = first("rooms.room-type", { active: true });
  const guest = first("party.account", { kind: ["guest"] });
  const account = first("folio.folio", { state: ["open"] });
  const asked = {
    arrivalOn: on(1),
    departureOn: on(3),
    adults: 2,
    childAges: [],
  };
  const reads: readonly (readonly [string, unknown?])[] = [
    ["rooms.availability", { ...asked, contract: null }],
    ["rooms.availability", { ...asked, contract: contract.id }],
    [
      "rooms.free",
      {
        arrivalOn: asked.arrivalOn,
        departureOn: asked.departureOn,
        roomType: type.id,
        except: coming.id,
      },
    ],
    [
      "pricing.quote",
      { ...asked, roomType: type.id, board: "BB", total: 100, contract: null },
    ],
    ["party.account:get", guest.id],
    ["party.duplicates.find", { name: "Ayşe", exclude: guest.id }],
    [
      "party.duplicates.find",
      { name: "Ayşe", phone: "0532 111 22 33", exclude: guest.id },
    ],
    ["bookings.autoAssign.preview", { day: DAY }],
    ["bookings.cancel.preview", { booking: coming["booking"] }],
    ["stays.checkIn.read", { bookingRoom: coming.id }],
    ["stays.checkOut.preview", { stays: [inside["stay"]] }],
    ["folio.serviceDays"],
    ["folio.search", { text: "", except: account.id }],
    ["billing.book.categories"],
    ["nightaudit.read"],
    [
      "pricing.tariff.raisePreview",
      {
        contract: null,
        change: { kind: "percent", percent: 10 },
        step: 1000,
        roomTypes: [],
        seasons: [],
        effectiveFrom: DAY,
      },
    ],
  ];
  // The lists are asked in screen-filters.test.ts.
  const refused = reads.flatMap(([channel, input]) => {
    const message = house.world.refusal(channel, input);
    return message === undefined ? [] : [`${channel}: ${message}`];
  });
  expect(refused).toEqual([]);
});
