// A way out of a window closes it first: the screen under it stays in its tab, and is not come back
// to with the window over it.
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import { smallHotel, tl } from "../support/house";
import { showProgram } from "../support/window";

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

const list = async (menu: string, tab: RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("link", { name: menu }));
  await screen.findByRole("heading", { name: menu });
  fireEvent.click(await screen.findByRole("tab", { name: tab }));
};
const click = async (
  name: string | RegExp,
  place: HTMLElement = document.body
): Promise<void> => {
  fireEvent.click(await within(place).findByRole("button", { name }));
};
const more = async (name: string): Promise<void> => {
  await click("Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name }));
};
const openTab = async (name: RegExp): Promise<void> => {
  const strip = screen.getByRole("navigation", { name: "Açık sekmeler" });
  // The tab's own button stands before the one that closes it.
  const [tab] = await within(strip).findAllByRole("button", { name });
  fireEvent.click(tab as HTMLElement);
};
const dialog = (): Promise<HTMLElement> => screen.findByRole("dialog");
const isGone = (): Promise<void> =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

describe("ways out", { timeout: 60_000 }, () => {
  afterEach(cleanup);

  it("of the money that moved: the guest", async () => {
    const house = smallHotel({ program: PROGRAM });
    const guest = house.add("party.account", { name: "Veli Can" });
    const booking = house.book([house.want(house.standard, 0, 2)], {
      guest: guest.id,
    });
    house.call("billing.collect", {
      booking: booking.id,
      amount: tl(500),
      method: "cash",
    });
    showProgram(house);
    await list("Hesaplar ve kasa", /^Kasa/);
    await waitFor(() =>
      expect(document.querySelector("td [data-ui-record-link]")).toBeTruthy()
    );
    fireEvent.click(
      document.querySelector("td [data-ui-record-link]") as HTMLElement
    );
    await click("Veli Can", await screen.findByTestId("payment-dialog"));
    await screen.findByRole("heading", { name: "Veli Can" });
    await list("Hesaplar ve kasa", /^Kasa/);
    await isGone();
  });

  it("of a merge: the card that may be the same person", async () => {
    const house = smallHotel({ program: PROGRAM });
    for (const name of ["Veli Can", "Veli Cann"])
      house.add("party.account", { name, phone: "0532 610 44 18" });
    showProgram(house);
    await list("Misafirler", /^Misafirler/);
    await click("Veli Can");
    await screen.findByRole("heading", { name: "Veli Can" });
    await more("Aynı kişiyi birleştir");
    await click("Veli Cann", await dialog());
    await screen.findByRole("heading", { name: "Veli Cann" });
    await openTab(/^Veli Can$/);
    await screen.findByRole("heading", { name: "Veli Can" });
    await isGone();
  });

  it("of a guest leaving with money over: the account", async () => {
    const house = smallHotel({ program: PROGRAM });
    const booking = house.book([house.want(house.standard, 0, 1)]);
    house.checkIn(booking, house.rooms[0]);
    house.call("billing.collect", {
      booking: booking.id,
      amount: tl(50_000),
      method: "cash",
      accept: ["over_debt"],
    });
    house.days(1);
    showProgram(house);
    await list("Konaklayanlar", /^İçeride/);
    await click(/: Çıkış yap$/);
    await click("Hesabı aç", await dialog());
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: "Konaklayanlar" })
      ).toBeNull()
    );
    await list("Konaklayanlar", /^İçeride/);
    await isGone();
  });

  it("of an invoice given back: its draft, prepared once", async () => {
    const house = smallHotel({ program: PROGRAM });
    const booking = house.book([house.want(house.standard, 0, 1)]);
    const stay = house.checkIn(booking, house.rooms[0]);
    house.days(1);
    const [draft] = house.checkOut([stay], { withInvoice: true }).invoices;
    const { id, version } = draft as { id: string; version: number };
    house.call("billing.invoice.issue", { invoice: id, version });
    const number = String(house.get("billing.invoice", id)["number"]);
    showProgram(house);
    await list("Hesaplar ve kasa", /^Faturalar/);
    await click(number);
    await screen.findByRole("heading", { name: new RegExp(number) });
    await more("İade et");
    await click("Taslağı hazırla", await dialog());
    await waitFor(() => expect(house.list("billing.invoice").total).toBe(2));
    await openTab(new RegExp(number));
    await screen.findByRole("heading", { name: new RegExp(number) });
    await isGone();
  });
});
