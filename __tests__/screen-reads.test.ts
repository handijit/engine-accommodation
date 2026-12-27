// A page whose read is refused never opens: the data process answers each read a record's page or
// dialog waits for, over the sample, and again once everything that can be taken back, closed or
// removed is.
import { ALL_RECORDS, PRICE } from "@handijitcom/engine-accommodation";
import { ACCOMMODATION_SAMPLE } from "@handijitcom/engine-accommodation/sqlite";
import { expect, it } from "vitest";

import { openHouse } from "./support/house";
import type { Row, Values } from "./support/house";

type Read = readonly [channel: string, input: unknown];

const REASON = "Yanlış yazıldı";
/** What the page of a record reads, by the record it is opened from. */
const PAGES = [
  ["bookings.booking", "bookings.detail", "booking"],
  ["bookings.booking", "folio.ofBooking", "booking"],
  ["folio.folio", "folio.detail", "folio"],
  ["billing.invoice", "billing.invoice.detail", "invoice"],
  ["billing.payment", "billing.payment.detail", "movement"],
  ["agency.contract", "agency.contract.detail", "contract"],
  ["agency.contract", "pricing.tariff.read", "contract"],
  ["party.account", "party.account.state", "guest"],
  ["party.account", "party.account.statement", "guest"],
  ["party.account", "party.duplicates.merged", "guest"],
  ["stays.guest", "stays.guest.identity", "guest"],
] as const;
/** What takes a record back, gives it up or closes it. */
const ENDS = [
  ["folio.folio", "folio.reopen", "folio"],
  ["folio.folio", "folio.close", "folio"],
  ["billing.invoice", "billing.invoice.issue", "invoice"],
  ["billing.invoice", "billing.invoice.return", "invoice"],
  ["billing.invoice", "billing.invoice.cancel", "invoice"],
  ["billing.payment", "billing.collect.reverse", "movement"],
  ["housekeeping.lost-item", "housekeeping.lostItem.close", "item"],
  ["bookings.booking", "bookings.noShow", "booking"],
  ["bookings.booking", "bookings.cancel", "booking"],
  ["agency.contract", "agency.contract.end", "contract"],
] as const;

/** A price is a row of the list its page edits whole: it has no page of its own. */
const OPENED = ALL_RECORDS.filter((record) => record !== PRICE);

it("opens the pages whatever became of the record", () => {
  const house = openHouse({ sector: { sample: ACCOMMODATION_SAMPLE } });
  house.call("sample.load");
  const every = (channel: string): readonly Row[] =>
    house.list(channel, { limit: 200 }).rows;
  const isAnswered = ([channel, input]: Read): boolean => {
    try {
      house.call(channel, input);
      return true;
    } catch {
      return false;
    }
  };
  const act = (channel: string, input: Values): boolean =>
    isAnswered([channel, input]);
  const readAll = (): void => {
    const reads: Read[] = [
      ...PAGES.flatMap(([record, channel, key]) =>
        every(record).map(({ id }): Read => [channel, { [key]: id }])
      ),
      ...OPENED.flatMap(({ channel = "" }) =>
        every(channel).map(({ id }): Read => [`${channel}:get`, id])
      ),
    ];
    expect(new Set(reads.map(([channel]) => channel)).size).toBeGreaterThan(20);
    expect(reads.filter((read) => !isAnswered(read))).toEqual([]);
  };
  readAll();
  // Everyone in the house leaves, and the first of them comes back.
  const left = every("bookings.booking").flatMap((booking) =>
    house.detail(booking).rooms.flatMap(({ id, stay }) => {
      if (stay === null) return [];
      house.checkOut([stay]);
      return [id];
    })
  );
  expect(left.length).toBeGreaterThan(1);
  readAll();
  house.call("stays.checkOut.reverse", { bookingRoom: left[0] });
  readAll();
  // One room is given up alone; the bookings after it are given up whole.
  expect(
    every("bookings.room").some(({ id }) =>
      act("bookings.cancelRoom", { bookingRoom: id, reason: REASON })
    )
  ).toBe(true);
  const ended = ENDS.filter(
    ([record, channel, key]) =>
      every(record).filter(({ id, version }) =>
        act(channel, {
          [key]: id,
          ...(channel === "billing.invoice.issue"
            ? { version }
            : { reason: REASON, outcome: "disposed" }),
        })
      ).length > 0
  ).map(([, channel]) => channel);
  expect(ended).toEqual(ENDS.map(([, channel]) => channel));
  readAll();
  // What nothing holds is removed; the pages of what is left still find what they name.
  const removed = ALL_RECORDS.filter(
    ({ channel = "" }) =>
      every(channel).filter(({ id, version }) =>
        act(`${channel}:remove`, { id, version })
      ).length > 0
  );
  expect(removed.length).toBeGreaterThan(5);
  readAll();
}, 120_000);
