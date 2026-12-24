import { formatDay } from "@handijitcom/app-kit";
import {
  EngineProvider,
  ProgramFrame,
} from "@handijitcom/app-kit/program-react";
import { ALL_RECORDS } from "@handijitcom/engine-accommodation";
import { ACCOMMODATION_SAMPLE } from "@handijitcom/engine-accommodation/sqlite";
import { undeclaredCells } from "@handijitcom/qa";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import type { Route } from "../../lib/react/routes";
import { Screen } from "../../lib/react/screen";
import { on, openHouse, smallHotel } from "../support/house";
import type { House } from "../support/house";

// The frame around a program's screens: its updates and licence are other packages' screens.
vi.mock("@handijitcom/electron/renderer", () => ({
  syncTheme: () => () => undefined,
  updateClient: {},
}));
vi.mock("@handijitcom/electron/update-ui", () => ({
  UpdateGate: ({ children }: { children: ReactNode }) => children,
  UpdateBanner: () => null,
}));
vi.mock("@handijitcom/license/react", () => ({
  LicenseGate: ({ children }: { children: ReactNode }) => children,
  LicenseBanner: () => null,
  LicenseSettings: () => null,
  useLicense: () => ({ status: "active" }),
}));

/** A screen over the world's own channels, in the program's frame. */
const show = (house: House, route: Route): void => {
  const bridge = {
    invoke: (
      channel: string,
      input: { channel: string; input: unknown }
    ): Promise<unknown> => {
      switch (channel) {
        case "program:invoke":
          return Promise.resolve(
            house.world.answer(input.channel, input.input)
          );
        case "program:info":
          return Promise.resolve({
            name: "Program",
            version: "1.0.0",
            readOnly: false,
          });
        case "encryption:state":
          return Promise.resolve({ status: "off" });
        default:
          return Promise.resolve([]);
      }
    },
  } as never;
  Object.assign(window, {
    desktop: {
      invoke: () => Promise.resolve(null),
      on: () => () => undefined,
      platform: "darwin",
    },
  });
  render(
    <ProgramFrame<Route>
      name="Program"
      glyph={"program-frame" as never}
      bridge={bridge}
      initial={route}
      items={[]}
      settings={
        { id: "settings", route: { view: "settings" }, icon: null } as never
      }
      help={[]}
      helpScreenOf={() => "today" as never}
    >
      {(now) => (
        <EngineProvider
          profile={PROGRAM}
          terms={PROGRAM.lookup}
          records={ALL_RECORDS}
        >
          <Screen route={now} bridge={bridge} hasClosing />
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

/** The cell of a row, found by the row's own text and the column's heading. */
const cell = async (row: string, column: string): Promise<HTMLElement> => {
  const line = (await screen.findAllByText(row))
    .map((each) => each.closest("tr"))
    .find((each) => each !== null) as HTMLElement;
  const at = [
    ...(line.closest("table") as HTMLTableElement).querySelectorAll("thead th"),
  ].findIndex((heading) => heading.textContent === column);
  return line.children[at] as HTMLElement;
};
const type = async (place: HTMLElement, value: string): Promise<void> => {
  const button = place.querySelector<HTMLElement>("[data-ui-cell-stop]");
  await act(async () => {
    fireEvent.click(button as HTMLElement);
    await Promise.resolve();
  });
  const field = place.querySelector("input") as HTMLInputElement;
  fireEvent.change(field, { target: { value } });
  await act(async () => {
    fireEvent.keyDown(field, { key: "Enter" });
    await Promise.resolve();
  });
};
const isOpen = (place: HTMLElement): boolean =>
  place.querySelector("[data-ui-cell-stop]") !== null;

describe("the tables", { timeout: 120_000 }, () => {
  it("say of every amount, measure and phone whether it is typed in its cell", async () => {
    const house = openHouse({
      program: PROGRAM,
      sector: { sample: ACCOMMODATION_SAMPLE },
    });
    house.call("sample.load");
    const first = (record: string, filters = {}): string =>
      house.list(record, { filters, limit: 1 }).rows[0]?.id as string;
    const inHouse = first("bookings.booking", { state: ["in_house"] });
    const contract = first("agency.contract");
    const agency = house.get("agency.contract", contract)["account"] as string;
    const guest = first("party.account", { kind: ["guest"] });
    const routes: Route[] = [
      ...(["option", "confirmed", "cancelled", "all", "channels"] as const).map(
        (tab) => ({ view: "bookings", tab }) as const
      ),
      { view: "channel-close" },
      ...["rooms", "account", "occupants"].map(
        (tab) => ({ view: "booking", id: inHouse, tab }) as const
      ),
      ...(["arriving", "in", "leaving", "all"] as const).map(
        (tab) => ({ view: "occupants", tab }) as const
      ),
      ...(["open", "closed", "invoices", "till", "book"] as const).map(
        (tab) => ({ view: "accounts", tab }) as const
      ),
      { view: "account", id: first("folio.folio", { state: ["open"] }) },
      { view: "day-ends" },
      ...(["person", "company", "agency", "debtors", "all"] as const).map(
        (tab) => ({ view: "guests", tab }) as const
      ),
      ...["summary", "bookings", "account"].map(
        (tab) => ({ view: "guest", id: guest, tab }) as const
      ),
      { view: "guest", id: agency, tab: "contracts" },
      ...(["rooms", "types", "blocks"] as const).map(
        (tab) => ({ view: "rooms", tab }) as const
      ),
      ...(["lost", "closed"] as const).map(
        (tab) => ({ view: "housekeeping", tab }) as const
      ),
      { view: "staff", tab: "active" },
      ...(["contracts", "extras"] as const).map(
        (tab) => ({ view: "prices", tab }) as const
      ),
      ...["allotment", "bookings"].map(
        (tab) => ({ view: "contract", id: contract, tab }) as const
      ),
    ];
    const open: string[] = [];
    let drawn = 0;
    for (const route of routes) {
      show(house, route);
      await vi
        .waitFor(
          () =>
            expect(document.querySelector("tbody tr, [role=alert]")).not.toBe(
              null
            ),
          { timeout: 5_000 }
        )
        .catch(() => open.push(`${JSON.stringify(route)}: no table`));
      await act(async () => {
        await Promise.resolve();
      });
      drawn += document.querySelectorAll("tbody tr").length;
      open.push(
        ...undeclaredCells().map((each) => `${JSON.stringify(route)}: ${each}`)
      );
      cleanup();
    }
    expect(open).toEqual([]);
    expect(drawn).toBeGreaterThan(150);
  });

  it("are typed in place: a room's adults, an agency's rooms, a number read wrong, a reminder", async () => {
    const house = smallHotel({ program: PROGRAM });
    const booking = house.book([house.want(house.standard, 0, 2)]);
    show(house, { view: "booking", id: booking.id, tab: "rooms" });
    await type(await cell("Standart", "Yetişkin"), "3");
    await waitFor(() =>
      expect(house.firstRoom(booking)).toMatchObject({ adults: 3 })
    );
    await type(await cell("Standart", "Çocuk yaşları"), "beş");
    expect(
      await screen.findByText("Yaşları virgülle yazın: 4, 9.")
    ).toBeTruthy();
    cleanup();

    const agency = house.add("party.account", { name: "Tur", kind: "agency" });
    const contract = house.add("agency.contract", {
      account: agency.id,
      name: "Yaz",
      starts_on: on(0),
      ends_on: on(3),
      rate_mode: "net",
    });
    const nights = () =>
      house
        .call<{ nights: { on: string; cells: { rooms: number | null }[] }[] }>(
          "agency.allotment.usage",
          { contract: contract.id, from: on(0), days: 2 }
        )
        .nights.map(({ cells }) => cells.map(({ rooms }) => rooms));
    show(house, { view: "contract", id: contract.id, tab: "allotment" });
    const before = nights();
    await type(await cell(formatDay(on(0)), "Standart"), "1");
    await waitFor(() => expect(nights()).not.toEqual(before));
    cleanup();

    // The route is drawn though nobody had breakfast yet.
    show(house, { view: "occupants", tab: "breakfast" });
    expect(await screen.findByText(/kahvaltı verilecek oda yok/)).toBeTruthy();
    cleanup();

    house.checkIn(booking, house.rooms[0]);
    const sleeper = house.list("stays.guest").rows[0] as { id: string };
    const name = String(house.get("stays.guest", sleeper.id)["name"]);
    show(house, { view: "occupants", tab: "all" });
    await type(await cell(name, "Belge no"), "123");
    expect(
      await screen.findByText(
        "T.C. kimlik numarası 11 hanedir; numarayı kontrol edin."
      )
    ).toBeTruthy();
    expect(isOpen(await cell(name, "Giriş"))).toBe(false);
    cleanup();
    show(house, { view: "occupants", tab: "notices" });
    await type(await cell(name, "Doğum"), "1990-05-04");
    await waitFor(() =>
      expect(house.get("stays.guest", sleeper.id)["birth_on"]).toBe(
        "1990-05-04"
      )
    );
    expect(undeclaredCells()).toEqual([]);
    cleanup();

    show(house, { view: "booking", id: booking.id });
    fireEvent.click(
      await screen.findByRole("button", { name: "Hatırlatma ekle" })
    );
    const line = within(screen.getByTestId("reminders")).getAllByRole(
      "row"
    )[1] as HTMLElement;
    await type(line.children[0] as HTMLElement, "Dekontu iste");
    await act(async () => {
      fireEvent.blur(line);
      await new Promise((done) => setTimeout(done, 20));
    });
    await waitFor(() =>
      expect(
        house.call("messaging.task.list", { of: { booking: booking.id } })
      ).toMatchObject([{ title: "Dekontu iste" }])
    );
  });
});
