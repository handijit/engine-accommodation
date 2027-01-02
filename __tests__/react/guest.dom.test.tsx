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
import { DAY, on, smallHotel, tl } from "../support/house";
import type { House, Row } from "../support/house";
import { show } from "../support/window";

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

const press = (name: RegExp | string, place = screen as typeof screen): void =>
  void fireEvent.click(place.getByRole("button", { name }));
/** "Geri al" of the message that says it; the messages of before may still stand. */
const takeBack = async (said: string): Promise<void> => {
  let box: HTMLElement | null = (await screen.findAllByText(said)).at(
    -1
  ) as HTMLElement;
  while (box !== null && within(box).queryByText("Geri al") === null)
    box = box.parentElement;
  fireEvent.click(within(box as HTMLElement).getByText("Geri al"));
};
const inside = (testId: string) =>
  within(screen.getByTestId(testId)) as unknown as typeof screen;
const type = (field: HTMLElement, value: string): void => {
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value } });
};
const known = (house: House): Row =>
  house.add("party.account", {
    name: "Mehmet Kaya",
    kind: "guest",
    phone: "05321112233",
    email: "mehmet@ornek.com",
  });
const balance = (house: House, { id: guest }: Row): number =>
  house.call<{ balance: number }>("party.account.state", { guest }).balance;

describe("a guest and what they owe", { timeout: 60_000 }, () => {
  // The screens read the computer's day: it is the house's.
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse(`${DAY}T12:00:00Z`), toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("writes a debt, corrects it from its row and deletes it; each is taken back", async () => {
    const house = smallHotel({ program: PROGRAM });
    const guest = known(house);
    show(house, { view: "guest", id: guest.id, tab: "account" });
    fireEvent.click(await screen.findByRole("button", { name: /Diğer/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Borç yaz" }));
    const dialog = await screen.findByTestId("charge-dialog");
    const amount = within(dialog).getByRole("textbox", { name: /^Tutar/ });
    type(amount, "1500");
    fireEvent.blur(amount);
    type(
      within(dialog).getByRole("textbox", { name: /^Açıklama/ }),
      "Kırılan ayna"
    );
    fireEvent.submit(dialog.querySelector("form") as HTMLFormElement);
    await waitFor(() => expect(balance(house, guest)).toBe(tl(1_500)));

    /** Opens the debt from its row; the rows are drawn again after every change. */
    const open = async (): Promise<void> => {
      await waitFor(() => {
        fireEvent.click(
          screen
            .getAllByRole("cell", { name: "Kırılan ayna" })
            .at(-1) as HTMLElement
        );
        screen.getByTestId("hand-debt");
      });
    };
    await open();
    await within(await screen.findByTestId("hand-debt")).findByText(
      "Kırılan ayna"
    );
    press("Düzelt", inside("hand-debt"));
    const again = await screen.findByTestId("charge-dialog");
    const right = within(again).getByRole("textbox", { name: /^Tutar/ });
    type(right, "1200");
    fireEvent.blur(right);
    fireEvent.submit(again.querySelector("form") as HTMLFormElement);
    await waitFor(() => expect(balance(house, guest)).toBe(tl(1_200)));
    // The notice before it is closed: its "Geri al" would take back what was put right since.
    await screen.findByText("Borç düzeltildi.");
    await waitFor(() =>
      expect(screen.queryByText(/borç yazıldı\.$/)).toBeNull()
    );
    await takeBack("Borç düzeltildi.");
    await waitFor(() => expect(balance(house, guest)).toBe(tl(1_500)));

    await open();
    await within(await screen.findByTestId("hand-debt")).findByText(
      "Kırılan ayna"
    );
    press("Sil", inside("hand-debt"));
    await waitFor(() => expect(balance(house, guest)).toBe(0));
    await takeBack("Borç silindi.");
    await waitFor(() => expect(balance(house, guest)).toBe(tl(1_500)));

    await open();
    await within(await screen.findByTestId("hand-debt")).findByText(
      "Kırılan ayna"
    );
    press("Sil", inside("hand-debt"));
    await waitFor(() => expect(balance(house, guest)).toBe(0));
    await screen.findByText("Borç silindi.");
    // Written again on another computer before "Geri al" is pressed here.
    const { id: charge } = house
      .engine()
      .data.db.prepare("SELECT source_id AS id FROM party_movement LIMIT 1")
      .get() as { id: string };
    house.call("party.charge.change", {
      charge,
      amount: tl(300),
      date: DAY,
      description: "Kırılan ayna",
    });
    await takeBack("Borç silindi.");
    await screen.findByText("Bu borç sonradan değişti; geri alınmadı.");
    expect(balance(house, guest)).toBe(tl(300));
  });

  it("opens the account on every movement, each with its booking and its own record", async () => {
    const house = smallHotel({ program: PROGRAM });
    const guest = known(house);
    house.call("party.charge", {
      guest: guest.id,
      amount: tl(100),
      date: on(-400),
      description: "Eski borç",
    });
    const booking = house.book([house.want(house.standard, 0, 2)], {
      guest: guest.id,
    });
    house.call("billing.collect", {
      booking: booking.id,
      amount: tl(500),
      method: "cash",
    });
    show(house, { view: "guest", id: guest.id, tab: "account" });
    const table = await screen.findByRole("table", { name: "Hesap dökümü" });
    await within(table).findByText("Eski borç");
    expect(
      within(table).getByRole("columnheader", { name: /Rezervasyon/ })
    ).toBeTruthy();
    fireEvent.click(within(table).getByRole("button", { name: /^TH-/ }));
    const paid = await screen.findByTestId("payment-dialog");
    await within(paid).findByText("Nakit");
    fireEvent.click(
      within(paid)
        .getAllByRole("button", { name: "Kapat" })
        .at(-1) as HTMLElement
    );
    const code = String(house.get("bookings.booking", booking.id)["code"]);
    fireEvent.click(
      within(table).getByRole("button", { name: new RegExp(`^${code}`) })
    );
    await screen.findByTestId("booking");
  });

  it("opens a booking of the guest by its day, not by a room's number", async () => {
    const house = smallHotel({ program: PROGRAM });
    const guest = known(house);
    house.book([house.want(house.standard, 1, 2)], { guest: guest.id });
    show(house, { view: "guest", id: guest.id, tab: "bookings" });
    const day = await screen.findByRole("button", {
      name: on(1).split("-").reverse().join("."),
    });
    expect(day.closest("td")?.cellIndex).toBe(0);
    fireEvent.click(day);
    await screen.findByTestId("booking");
  });

  it("discounts a booking on its page and in the list, and says why it cannot", async () => {
    const house = smallHotel({ program: PROGRAM });
    const booking = house.book([house.want(house.standard, 1, 2)]);
    const off = () => house.get("bookings.booking", booking.id)["discount"];
    show(house, { view: "booking", id: booking.id });
    const field = async () =>
      screen.findByRole<HTMLInputElement>("textbox", { name: /^İskonto/ });
    type(await field(), "250");
    fireEvent.keyDown(await field(), { key: "Enter" });
    await waitFor(() => expect(off()).toBe(tl(250)));
    await takeBack("İskonto kaydedildi.");
    await waitFor(() => expect(off()).toBeNull());
    await waitFor(async () => expect((await field()).value).toBe(""));
    type(await field(), "abc");
    fireEvent.blur(await field());
    expect(off()).toBeNull();
    type(await field(), "999999");
    fireEvent.blur(await field());
    await screen.findByText(/İskonto, rezervasyonun tutarını aşıyor/);
    cleanup();

    show(house, { view: "bookings", tab: "all" });
    const table = await screen.findByRole("table");
    const cell = await within(table).findByRole("button", { name: /İskonto/ });
    fireEvent.click(cell);
    const box = await within(table).findByRole("textbox", { name: /İskonto/ });
    type(box, "%10");
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() =>
      expect(house.get("bookings.booking", booking.id)["discount_rate"]).toBe(
        1_000
      )
    );
  });

  it("finds a known guest by the name typed, and lets go of them when another is typed", async () => {
    const house = smallHotel({ program: PROGRAM });
    known(house);
    show(house, { view: "booking-new" });
    const name = await screen.findByRole<HTMLInputElement>("combobox", {
      name: /^Ad soyad/,
    });
    const phone = screen.getByRole<HTMLInputElement>("combobox", {
      name: /^Telefon/,
    });
    type(name, "kaya");
    fireEvent.click(await screen.findByRole("option", { name: /Mehmet Kaya/ }));
    await waitFor(() => expect(name.value).toBe("Mehmet Kaya"));
    await waitFor(() => expect(phone.value).not.toBe(""));
    const who = screen.getByRole<HTMLInputElement>("combobox", {
      name: /^Kayıtlı misafir/,
    });
    expect(who.value).toContain("Mehmet Kaya");
    type(name, "Ali Demir");
    await waitFor(() => expect(who.value).toBe(""));
    expect([name.value, phone.value]).toEqual(["Ali Demir", ""]);

    // The name is left, and its list with it.
    fireEvent.blur(name);
    await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
    type(phone, "0532 111");
    fireEvent.click(await screen.findByRole("option", { name: /Mehmet Kaya/ }));
    await waitFor(() => expect(who.value).toContain("Mehmet Kaya"));
    expect(name.value).toBe("Ali Demir");
  });

  it("opens the card there is when a new one is given its name", async () => {
    const house = smallHotel({ program: PROGRAM });
    known(house);
    show(house, { view: "guests", isAdding: true });
    type(await screen.findByRole("combobox", { name: /^Ad/ }), "Mehmet");
    fireEvent.click(await screen.findByRole("option", { name: /Mehmet Kaya/ }));
    await screen.findByTestId("guest");
  });
});
