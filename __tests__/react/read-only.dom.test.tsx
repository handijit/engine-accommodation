// A program whose license is over: what is read opens, what is a form does not.
import { LICENSE_TEXTS } from "@handijitcom/license";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import { AccommodationProgram } from "../../lib/react/program";
import { isWriteRoute } from "../../lib/react/routes";
import { smallHotel } from "../support/house";

const license = vi.hoisted(() => ({ status: "active" }));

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
  useLicense: () => license,
}));

afterEach(cleanup);

/** The whole program over the world's own channels. */
const start = async (status: string): Promise<void> => {
  license.status = status;
  const { world } = smallHotel({ program: PROGRAM });
  const answers: Readonly<Record<string, unknown>> = {
    "program:info": { name: "Program", version: "1.0.0", readOnly: false },
    "program:seen": ["first-run", "tour-offer"],
    "encryption:state": { status: "off" },
  };
  const bridge = {
    invoke: (channel: string, input: { channel: string; input: unknown }) =>
      Promise.resolve(
        channel === "program:invoke"
          ? world.answer(input.channel, input.input)
          : (answers[channel] ?? [])
      ),
  } as never;
  Object.assign(window, {
    desktop: {
      invoke: () => Promise.resolve(null),
      on: () => () => undefined,
      platform: "win32",
    },
  });
  render(<AccommodationProgram program={PROGRAM} bridge={bridge} />);
  await screen.findByRole("heading", { level: 1, name: "Bugün" });
};
const press = (key: string, more: KeyboardEventInit = {}): void => {
  fireEvent.keyDown(document.body, { key, ...more });
};

it("opens a new booking with Ctrl+N while it is licensed", async () => {
  await start("active");
  press("n", { ctrlKey: true });
  expect(await screen.findByTestId("booking-new")).toBeTruthy();
});

it("opens no form once the license is over, and still answers F2", async () => {
  await start("expired");
  press("n", { ctrlKey: true });
  await screen.findByText(LICENSE_TEXTS.readOnlyTooltip);
  expect(screen.queryByTestId("booking-new")).toBeNull();
  expect(screen.getByRole("heading", { level: 1, name: "Bugün" })).toBeTruthy();
  press("F2");
  expect(await screen.findByRole("dialog")).toBeTruthy();
});

it("locks the forms alone", () => {
  for (const route of [
    { view: "booking-new" },
    { view: "check-in", id: "a" },
    { view: "channel-import" },
    { view: "import" },
    { view: "guests", isAdding: true },
  ] as const)
    expect(isWriteRoute(route)).toBe(true);
  for (const route of [
    { view: "guests" },
    { view: "booking", id: "a" },
    { view: "close-day" },
    { view: "calendar", isAsking: true },
  ] as const)
    expect(isWriteRoute(route)).toBe(false);
});
