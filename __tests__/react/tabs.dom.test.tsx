// Every screen stays open in its tab, over a bar whose figures are the lists they open.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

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

const strip = (): HTMLElement =>
  screen.getByRole("navigation", { name: "Açık sekmeler" });
const openTab = (name: string | RegExp): void => {
  fireEvent.click(within(strip()).getByRole("button", { name }));
};
const bar = (): HTMLElement =>
  screen.getByRole("contentinfo", { name: "Durum çubuğu" });
/** The screen of the tab on view; the others stay in the document as they were left. */
const pane = (): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>(".hd-app-shell__content")].find(
    ({ style }) => style.display !== "none"
  ) as HTMLElement;

const open = async (menu: string): Promise<void> => {
  fireEvent.click(await screen.findByRole("link", { name: menu }));
  await screen.findByRole("heading", { name: menu });
};

it("opens the list a figure of the bar is of", async () => {
  const house = smallHotel({ program: PROGRAM });
  house.add("party.account", {
    name: "Mehmet Kaya",
    opening_balance: tl(500),
  });
  showProgram(house);
  await open("Raporlar");
  for (const [label, page, tab] of [
    ["Dolu oda", "Konaklayanlar", /^İçeride|^Konaklayan/],
    ["Bugün gelecek", "Konaklayanlar", /gelecek/i],
    ["Bugün çıkacak", "Konaklayanlar", /çıkacak/i],
    ["Alacak", "Misafirler", /borçlu/i],
    ["Kasa", "Hesaplar ve kasa", /^Kasa/],
    ["Banka", "Hesaplar ve kasa", /^Kasa/],
  ] as const) {
    const figure = await within(bar()).findByRole("button", {
      name: new RegExp(`^${label}`),
    });
    fireEvent.click(figure);
    await screen.findByRole("heading", { name: page });
    const chosen = await screen.findByRole("tab", {
      name: tab,
      selected: true,
    });
    if (page === "Konaklayanlar")
      await waitFor(() => {
        const said = figure.querySelector("strong")?.textContent;
        expect(said).toMatch(/^\d+$/);
        expect(chosen.textContent).toContain(said);
      });
  }
  expect(
    within(bar()).getByRole("button", { name: /^Alacak/ }).textContent
  ).toMatch(/500,00/);
  expect(
    within(strip()).getAllByRole("button", { name: "Konaklayanlar" })
  ).toHaveLength(1);
});

it("keeps what was searched while another tab is looked at", async () => {
  showProgram(smallHotel({ program: PROGRAM }));
  await open("Misafirler");
  const search = (): HTMLInputElement =>
    within(pane()).getByRole<HTMLInputElement>("searchbox");
  fireEvent.change(search(), { target: { value: "kaya" } });
  await open("Odalar");
  openTab("Misafirler");
  await screen.findByRole("heading", { name: "Misafirler" });
  expect(search().value).toBe("kaya");
});

it("closes the window of a new guest, and goes back to the list from one deleted", async () => {
  const house = smallHotel({ program: PROGRAM });
  showProgram(house);
  await open("Misafirler");
  fireEvent.click(
    (await screen.findAllByRole("button", { name: "Yeni misafir" }))[0]!
  );
  const form = within(await screen.findByRole("dialog"));
  fireEvent.change(form.getByLabelText(/^Ad/), {
    target: { value: "Mehmet Kaya" },
  });
  fireEvent.click(form.getByRole("button", { name: /kaydet|ekle|aç/i }));
  await screen.findByRole("heading", { name: "Mehmet Kaya" });
  openTab("Misafirler");
  await screen.findByRole("heading", { name: "Misafirler" });
  expect(screen.queryByRole("dialog")).toBeNull();
  openTab("Mehmet Kaya");
  await screen.findByRole("heading", { name: "Mehmet Kaya" });
  fireEvent.click(screen.getByRole("button", { name: "Diğer işlemler" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: /sil$/i }));
  fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: /sil$/i,
    })
  );
  await screen.findByRole("heading", { name: "Misafirler" });
  expect(
    within(strip()).queryByRole("button", { name: /Mehmet Kaya/ })
  ).toBeNull();
  // Its tab is closed: "Geri al" opens the page again, from whatever screen is on view.
  fireEvent.click(screen.getByRole("link", { name: "Raporlar" }));
  await screen.findByRole("heading", { name: "Raporlar" });
  fireEvent.click(await screen.findByRole("button", { name: "Geri al" }));
  await screen.findByRole("heading", { name: "Mehmet Kaya" });
});

it("asks for a free room every time F2 is pressed", async () => {
  showProgram(smallHotel({ program: PROGRAM }));
  await screen.findByRole("heading", { name: "Bugün" });
  for (let time = 0; time < 2; time += 1) {
    fireEvent.keyDown(window, { key: "F2", code: "F2" });
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Kapat",
      })
    );
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  }
});
