// The tour of a check-in ends on a button: the step before leaves the bookings on "Tümü", where the
// first of the list may be one given up, which has nothing to press.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, onTestFinished, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import { smallHotel } from "../support/house";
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

/** A page opened out of a list, and the tour's card on it. */
const WAIT = { timeout: 10_000 };
/** What the browser answers and jsdom does not: a tab behind the open one is not displayed. */
const isShown = (element: Element): boolean =>
  getComputedStyle(element).display !== "none" &&
  (element.parentElement === null || isShown(element.parentElement));

it("shows the next step of a booking that waits, after one given up was opened", async () => {
  Object.assign(Element.prototype, {
    checkVisibility(this: Element): boolean {
      return isShown(this);
    },
  });
  onTestFinished(() => {
    Reflect.deleteProperty(Element.prototype, "checkVisibility");
  });
  const house = smallHotel({ program: PROGRAM });
  const { book, call, standard, want } = house;
  const booked = (nights: number) => {
    const { id } = book([want(standard, 0, nights)]);
    const { contact_name: name } = house.get("bookings.booking", id);
    return { id, name: String(name) };
  };
  const gone = booked(2);
  call("bookings.cancel", { booking: gone.id, reason: "Vazgeçti" });
  const waits = booked(3);
  showProgram(house);
  fireEvent.click(await screen.findByRole("link", { name: "Yardım" }));
  fireEvent.click(await screen.findByRole("button", { name: /^Giriş yapın/ }));
  const step = async (title: string, page: string): Promise<HTMLElement> => {
    await screen.findByRole("heading", { name: page }, WAIT);
    return waitFor(() => {
      const card = [
        ...document.querySelectorAll<HTMLElement>("[data-ui-tour]"),
      ].find((each) => each.querySelector("h2")?.textContent === title);
      expect(card).toBeDefined();
      return card as HTMLElement;
    }, WAIT);
  };
  const next = (card: HTMLElement): void => {
    fireEvent.click(within(card).getByRole("button", { name: "İleri" }));
  };
  next(await step("Gelecekler", "Konaklayanlar"));
  next(await step("Rezervasyon", gone.name));
  // Were there no button, the step would be passed over and the tour closed.
  await step("Sıradaki adım", waits.name);
  expect(screen.getByRole("button", { name: "Giriş yap" })).toBeDefined();
}, 60_000);
