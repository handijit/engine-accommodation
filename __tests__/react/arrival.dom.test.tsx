// The arrival typed part by part: the stay keeps its nights, whatever the field says on the way.
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import type { Route } from "../../lib/react/routes";
import { DAY, smallHotel } from "../support/house";
import { show } from "../support/window";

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

const inDialog = (): HTMLElement =>
  screen.getAllByRole("dialog").at(-1) as HTMLElement;

type Place = {
  readonly name: string;
  readonly route: (house: ReturnType<typeof smallHotel>) => Route;
  /** From the page to the fields. */
  readonly open: () => Promise<void>;
  readonly scope: () => HTMLElement;
};
const PLACES: readonly Place[] = [
  {
    name: "Yeni rezervasyon",
    route: () => ({ view: "booking-new" }),
    open: () => Promise.resolve(),
    scope: () => document.body,
  },
  {
    name: "Oda ekle",
    route: (house) => ({
      view: "booking",
      id: house.book([house.want(house.standard, 2, 2)]).id,
    }),
    open: async () => {
      fireEvent.click(
        await screen.findByRole("button", { name: "Diğer işlemler" })
      );
      fireEvent.click(
        await screen.findByRole("menuitem", { name: "Oda ekle" })
      );
    },
    scope: inDialog,
  },
  {
    name: "Müsaitlik sor",
    route: () => ({ view: "calendar", isAsking: true }),
    open: async () => {
      await screen.findByTestId("ask-dialog");
    },
    scope: inDialog,
  },
];

describe.each(PLACES)("$name", ({ open, route, scope }) => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse(`${DAY}T12:00:00Z`), toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });
  const field = (name: RegExp): HTMLInputElement =>
    within(scope()).getByLabelText<HTMLInputElement>(name);
  const write = (name: RegExp, ...values: readonly string[]): void => {
    field(name).focus();
    for (const value of values)
      fireEvent.change(field(name), { target: { value } });
  };

  it.each([
    [
      "past a day its month does not have",
      // What the browser says as 31.10.2026 is typed over 02.02.2027.
      [
        "2027-02-03",
        "",
        "2027-01-31",
        "2027-10-31",
        "0002-10-31",
        "0020-10-31",
        "0202-10-31",
        "2026-10-31",
      ],
      ["2026-10-31", "2026-11-02"],
    ],
    [
      "over whole days",
      ["2027-02-15", "2027-10-15", "0002-10-15", "2026-10-15"],
      ["2026-10-15", "2026-10-17"],
    ],
  ])("keeps the two nights %s", async (_name, arrivals, stay) => {
    const house = smallHotel({ program: PROGRAM });
    show(house, route(house));
    await open();
    await waitFor(() => {
      expect(field(/^Giriş/)).toBeTruthy();
    });
    write(/^Giriş/, "2027-02-02");
    write(/^Çıkış/, "2027-02-04");
    write(/^Giriş/, ...arrivals);
    field(/^Çıkış/).focus();
    expect([field(/^Giriş/).value, field(/^Çıkış/).value]).toEqual(stay);
  });
});
