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
import { DAY, smallHotel, tl } from "../support/house";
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

/** A box to type in, whether or not it finds the records there are. */
const box = (name: RegExp): HTMLInputElement =>
  screen.queryByRole<HTMLInputElement>("textbox", { name }) ??
  screen.getByRole<HTMLInputElement>("combobox", { name });
const write = (name: RegExp, value: string): void => {
  fireEvent.change(box(name), { target: { value } });
};
const press = (name: RegExp | string): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};
const pick = (place: HTMLElement, name: string): void => {
  fireEvent.click(within(place).getByText(name));
};
const stateOf = (house: House, booking: Row): unknown =>
  house.get("bookings.booking", booking.id)["state"];
const pay = (house: House, booking: Row, amount: number): void => {
  house.call("billing.collect", {
    booking: booking.id,
    amount,
    method: "cash",
  });
};

describe("a hand that is new to the program", { timeout: 60_000 }, () => {
  // The screens read the computer's day: it is the house's.
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse(`${DAY}T12:00:00Z`), toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("clears the price and types another; an empty box takes the list's back", async () => {
    const house = smallHotel({ program: PROGRAM });
    show(house, {
      view: "booking-new",
      start: { roomType: house.standard.id },
    });
    await screen.findByText(/Toplam \(KDV dahil\)/);
    const listed = box(/^Tutar/).value;
    expect(listed).not.toBe("");
    fireEvent.focus(box(/^Tutar/));
    write(/^Tutar/, "");
    expect(box(/^Tutar/).value).toBe("");
    fireEvent.blur(box(/^Tutar/));
    await waitFor(() => expect(box(/^Tutar/).value).toBe(listed));
    fireEvent.focus(box(/^Tutar/));
    write(/^Tutar/, "");
    write(/^Tutar/, "2750");
    fireEvent.blur(box(/^Tutar/));
    write(/^Ad soyad/, "Nesrin Aksoy");
    const save = screen.getByRole("button", { name: "Rezervasyonu kaydet" });
    await waitFor(() =>
      expect(save.getAttribute("aria-disabled")).not.toBe("true")
    );
    fireEvent.click(save);
    await waitFor(() => {
      expect(house.list("bookings.booking").rows).toMatchObject([
        { total: tl(2_750) },
      ]);
    });
  });

  it("is asked what became of the money as a booking is given up", async () => {
    const house = smallHotel({ program: PROGRAM });
    const booking = house.book([house.want(house.standard, 2, 2)]);
    pay(house, booking, tl(1_000));
    show(house, { view: "booking", id: booking.id });
    fireEvent.click(await screen.findByRole("button", { name: /Diğer/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "İptal et" }));
    const dialog = await screen.findByTestId("end-dialog");
    const submit = await within(dialog).findByRole("button", {
      name: "İptal et",
    });
    await within(dialog).findByText("Geri verdim");
    fireEvent.click(submit);
    await within(dialog).findByText("Parayı ne yaptığınızı seçin.");
    expect(stateOf(house, booking)).toBe("confirmed");
    pick(dialog, "Geri verdim");
    fireEvent.click(submit);
    await waitFor(() => expect(stateOf(house, booking)).toBe("cancelled"));
    expect(house.call("billing.balances")).toMatchObject({ cash: 0 });
    // Pressed by mistake: it comes back from the same menu.
    fireEvent.click(await screen.findByRole("button", { name: /Diğer/ }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "İptali geri al" })
    );
    fireEvent.click(await screen.findByRole("button", { name: "Geri al" }));
    await waitFor(() => expect(stateOf(house, booking)).toBe("confirmed"));
  });

  it("is asked about a till that holds less; “Evet, yine de” is the yes", async () => {
    const house = smallHotel({ program: PROGRAM });
    const booking = house.book([house.want(house.standard, 3, 1)]);
    pay(house, booking, tl(500));
    house.call("billing.book.add", {
      kind: "expense",
      category: "Personel",
      amount: tl(500),
      method: "cash",
    });
    show(house, { view: "booking", id: booking.id });
    fireEvent.click(await screen.findByRole("button", { name: /Diğer/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "İptal et" }));
    const dialog = await screen.findByTestId("end-dialog");
    const submit = await within(dialog).findByRole("button", {
      name: "İptal et",
    });
    pick(dialog, "Geri verdim");
    fireEvent.click(submit);
    const yes = await screen.findByRole("button", { name: "Evet, yine de" });
    expect(stateOf(house, booking)).toBe("confirmed");
    fireEvent.click(yes);
    await waitFor(() => expect(stateOf(house, booking)).toBe("cancelled"));
    expect(house.call("billing.balances")).toMatchObject({ cash: -tl(500) });
  });

  it("splits what is paid at the desk and writes the rest as a debt", async () => {
    const house = smallHotel({ program: PROGRAM });
    const booking = house.book([house.want(house.standard, 0, 1)]);
    house.checkIn(booking, house.rooms[0]);
    house.days(1);
    show(house, { view: "booking", id: booking.id });
    fireEvent.click(await screen.findByRole("button", { name: "Çıkış yap" }));
    const dialog = await screen.findByTestId("check-out-dialog");
    await within(dialog).findByText(/ kalan$/);
    const submit = () =>
      within(dialog).getByRole("button", { name: /çıkış yap$/iu });
    write(/^Alınan/, "9000");
    fireEvent.click(submit());
    await within(dialog).findByText(/Alınan tutar kalandan çok/);
    write(/^Alınan/, "1000");
    press("Kalanı başka türle al");
    write(/^Alınan \(2\)/, "500");
    fireEvent.click(submit());
    await within(dialog).findByText(/için ödeme alın ya da/);
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /borç yaz/ }));
    fireEvent.click(submit());
    await waitFor(() => expect(stateOf(house, booking)).toBe("checked_out"));
    expect(house.list("billing.payment").total).toBe(2);
    const [account] = house.call<{ left: number }[]>("folio.ofBooking", {
      booking: booking.id,
    });
    expect(account?.left).toBe(tl(1_500) + 2_727);
  });

  it("sees who is in a room before letting another guest in", async () => {
    const house = smallHotel({ program: PROGRAM });
    const [first] = house.rooms;
    house.checkIn(house.book([house.want(house.standard, 0, 1)]), first, [
      house.person("Seda Kurt"),
    ]);
    house.days(1);
    const next = house.book([
      house.want(house.standard, 1, 2, { room: first.id }),
    ]);
    show(house, { view: "check-in", id: house.firstRoom(next).id });
    expect(await screen.findAllByText(/Seda Kurt/)).not.toEqual([]);
  });
});
