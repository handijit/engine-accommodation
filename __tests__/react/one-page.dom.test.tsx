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
import { DAY, on, smallHotel, tl } from "../support/house";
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

const press = (name: string): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};
/** A box to type in, whether or not it finds the records there are. */
const boxOf = (name: RegExp): HTMLInputElement =>
  screen.queryByRole<HTMLInputElement>("textbox", { name }) ??
  screen.getByRole<HTMLInputElement>("combobox", { name });
const write = (name: RegExp, value: string): void => {
  fireEvent.change(boxOf(name), { target: { value } });
};

/** A button that waits for what its form reads. */
const isHeld = (name: string, place = document.body): boolean => {
  const button = within(place).getByRole("button", { name });
  return (
    button.hasAttribute("disabled") ||
    button.getAttribute("aria-disabled") === "true"
  );
};

describe("one page", { timeout: 60_000 }, () => {
  afterEach(cleanup);

  it("says a press is taken and takes no second one until its answer", async () => {
    const house = smallHotel({ program: PROGRAM });
    const booking = house.book([house.want(house.standard, 0, 2)], {
      optionUntil: `${on(1)}T18:00`,
    });
    const waiting: (() => void)[] = [];
    show(house, { view: "booking", id: booking.id }, (channel) =>
      channel === "bookings.confirm"
        ? new Promise((resolve) => {
            waiting.push(resolve);
          })
        : undefined
    );
    const confirm = await screen.findByRole("button", { name: "Kesinleştir" });
    fireEvent.click(confirm);
    expect(confirm.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(confirm);
    await waitFor(() => expect(waiting).toHaveLength(1));
    waiting[0]?.();
    await screen.findByText("Rezervasyon kesinleşti.");
    expect(waiting).toHaveLength(1);
  });

  it("writes a booking with its deposit, the seldom asked closed", async () => {
    const house = smallHotel({ program: PROGRAM });
    show(house, {
      view: "booking-new",
      start: { roomType: house.standard.id },
    });
    await screen.findByText(/Toplam \(KDV dahil\)/);
    expect(screen.getByText("Diğer bilgiler").closest("details")?.open).toBe(
      false
    );
    // The total is written before the tax and the contracts are read.
    await waitFor(() => expect(isHeld("Rezervasyonu kaydet")).toBe(false));
    press("Rezervasyonu kaydet");
    await screen.findByText("Adını yazın.");
    write(/^Ad soyad/, "Nesrin Aksoy");
    write(/^Kapora/, "300000");
    press("Rezervasyonu kaydet");
    await screen.findAllByText(/fazlası misafirin alacağı olur/);
    fireEvent.click(await screen.findByRole("button", { name: "Düzelt" }));
    expect(house.list("bookings.booking").rows).toEqual([]);
    write(/^Kapora/, "500");
    await waitFor(() => expect(isHeld("Rezervasyonu kaydet")).toBe(false));
    press("Rezervasyonu kaydet");
    await waitFor(() => {
      expect(house.list("bookings.booking").rows).toMatchObject([
        { contact_name: "Nesrin Aksoy" },
      ]);
      expect(house.list("billing.payment").rows).toMatchObject([
        { amount: tl(500) },
      ]);
    });
  });

  it("asks at the check-in for the identity the law wants, then lets in", async () => {
    const house = smallHotel({ program: PROGRAM });
    const booking = house.book([house.want(house.standard, 0, 2)]);
    const { id } = house.firstRoom(booking);
    const { idNo } = house.person();
    show(house, { view: "check-in", id });
    await screen.findByTestId("check-in");
    write(/^Ad/, "Ayşe");
    write(/^Soyad/, "Yılmaz");
    press("Girişi tamamla");
    await screen.findByText("İşaretli alanları doldurun.");
    expect(house.firstRoom(booking).stay).toBeNull();
    write(/^T\.C\. kimlik no/, String(idNo));
    press("Girişi tamamla");
    await waitFor(() => {
      expect(house.firstRoom(booking).stay).not.toBeNull();
    });
  });

  /** The draft of a night and a service of its card's rate. */
  const drafted = (vat_rate: number) => {
    const house = smallHotel({ program: PROGRAM });
    const card = house.add("pricing.extra", {
      name: "Tur",
      sale_price: 100 * 10_000,
      vat_rate,
    });
    const booking = house.book([house.want(house.standard, 0, 1)]);
    const stay = house.checkIn(booking, house.rooms[0]);
    house.call("folio.post", { booking: booking.id, product: card.id });
    house.days(1);
    const [draft] = house.checkOut([stay], { withInvoice: true }).invoices;
    const { id } = draft as { id: string };
    const lines = () =>
      house
        .call<{
          document: { lines: { exemptionCode: string | null }[] };
        }>("billing.invoice.detail", { invoice: id })
        .document.lines.map(({ exemptionCode }) => exemptionCode);
    const isDraft = (): boolean =>
      house.get("billing.invoice", id)["status"] === "draft";
    show(house, { view: "invoice", id });
    return { isDraft, lines };
  };

  it("asks once why a line has no VAT before the invoice is issued", async () => {
    const { isDraft, lines } = drafted(0);
    fireEvent.click(
      await screen.findByRole("button", { name: "Faturayı kes" })
    );
    const dialog = await screen.findByRole("dialog");
    // No reason is suggested, and none is taken for given.
    expect(dialog.textContent).not.toContain("351");
    const inside = within(dialog);
    fireEvent.click(inside.getByRole("button", { name: "Faturayı kes" }));
    expect(isDraft()).toBe(true);
    fireEvent.click(inside.getByRole("combobox"));
    fireEvent.click(await screen.findByRole("option", { name: /^350/ }));
    fireEvent.click(inside.getByRole("button", { name: "Faturayı kes" }));
    await waitFor(() => {
      expect(isDraft()).toBe(false);
    });
    expect(lines()).toEqual([null, "350"]);
  });

  it("writes the reason on a draft beforehand", async () => {
    const { isDraft, lines } = drafted(0);
    await screen.findByRole("button", { name: "Faturayı kes" });
    fireEvent.click(screen.getByRole("button", { name: /Diğer işlemler/ }));
    fireEvent.click(await screen.findByText("KDV istisna kodu"));
    const inside = within(await screen.findByRole("dialog"));
    fireEvent.click(inside.getAllByRole("combobox")[0] as HTMLElement);
    fireEvent.click(await screen.findByRole("option", { name: /^350/ }));
    fireEvent.click(inside.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => {
      expect(lines()).toEqual([null, "350"]);
    });
    expect(isDraft()).toBe(true);
  });

  it("issues at once when every line has VAT", async () => {
    const { isDraft } = drafted(2_000);
    fireEvent.click(
      await screen.findByRole("button", { name: "Faturayı kes" })
    );
    await waitFor(() => {
      expect(isDraft()).toBe(false);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes the day with the till counted on it", async () => {
    const house = smallHotel({ program: PROGRAM });
    const booking = house.book([house.want(house.standard, 0, 3)]);
    house.checkIn(booking, house.rooms[0]);
    house.call("billing.collect", {
      booking: booking.id,
      amount: tl(1_000),
      method: "cash",
    });
    house.clock.now = Date.parse(`${on(1)}T00:30:00+03:00`);
    show(house, { view: "close-day" });
    await screen.findByText("Kasa sayımı");
    await waitFor(() => expect(isHeld("Günü kapat")).toBe(false));
    press("Günü kapat");
    await screen.findByText("Çekmecede saydığınız tutarı yazın.");
    write(/^Sayılan tutar/, "990");
    press("Günü kapat");
    await screen.findByText("Farkın nedenini yazın.");
    write(/^Fark nedeni/, "Bozuk para eksik");
    press("Günü kapat");
    await waitFor(() => {
      expect(house.call("nightaudit.list", {})).toMatchObject({
        rows: [{ day: DAY }],
      });
    });
  });

  it("takes a merge back from the menu; its message goes with it", async () => {
    const house = smallHotel({ program: PROGRAM });
    const [id = ""] = ["Veli Can", "Veli Cann"].map(
      (name) => house.add("party.account", { name, phone: "0532 610 44 18" }).id
    );
    show(house, { view: "guest", id });
    fireEvent.click(
      await screen.findByRole("button", { name: "Diğer işlemler" })
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Aynı kişiyi birleştir" })
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Bunu kullan: Veli Cann" })
    );
    press("Birleştir");
    await screen.findByText("İki kayıt birleştirildi.");
    fireEvent.click(screen.getByRole("button", { name: "Diğer işlemler" }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Birleştirmeyi geri al" })
    );
    await screen.findByText(/^Veli Cann yeniden açılır/);
    press("Birleştirmeyi geri al");
    await screen.findByText(/Birleştirme geri alındı; Veli Cann/);
    await waitFor(() => {
      expect(screen.queryByText("İki kayıt birleştirildi.")).toBeNull();
    });
    expect(house.list("party.account").total).toBe(2);
  });

  it("starts the statement with what was owed before its first day", async () => {
    const house = smallHotel({ program: PROGRAM });
    const { id } = house.add("party.account", {
      name: "Mehmet Kaya",
      opening_balance: tl(500),
    });
    show(house, { view: "guest", id });
    fireEvent.click(await screen.findByRole("tab", { name: /^Hesap/ }));
    fireEvent.click(await screen.findByRole("combobox", { name: "Dönem" }));
    fireEvent.click(await screen.findByRole("option", { name: "Tarih seç" }));
    await screen.findByLabelText("Başlangıç");
    expect(screen.queryByText("Önceki dönemden devreden")).toBeNull();
    fireEvent.change(screen.getByLabelText("Bitiş"), {
      target: { value: "2027-02-28" },
    });
    fireEvent.change(screen.getByLabelText("Başlangıç"), {
      target: { value: "2027-02-01" },
    });
    const carried = await screen.findByText("Önceki dönemden devreden");
    expect(carried.closest("tr")?.textContent).toMatch(/500,00.TL borçlu/);
  });

  it.each([
    [15, "Bekleyenler", 15],
    // Of a kind fifty are read: the heading says that more wait.
    [51, "Bekleyenler: 51 işten ilk 50 satır", 50],
  ])(
    "lists ten of %i that wait and brings the rest when asked",
    async (many, heading, read) => {
      const house = smallHotel({ program: PROGRAM });
      const { id } = house.add("party.account", { name: "Mehmet Kaya" });
      for (let index = 1; index <= many; index += 1)
        house.call("messaging.task.add", {
          of: { guest: id },
          title: `Ara ${String(index)}`,
          dueDate: DAY,
        });
      show(house, { view: "today" });
      await screen.findByRole("heading", { name: heading });
      const done = () => screen.getAllByRole("button", { name: "Yapıldı" });
      expect(done()).toHaveLength(10);
      press("Daha fazla göster");
      expect(done()).toHaveLength(read);
    }
  );

  const pick = async (list: RegExp, option: RegExp): Promise<void> => {
    fireEvent.click(await screen.findByRole("combobox", { name: list }));
    fireEvent.click(await screen.findByRole("option", { name: option }));
  };

  it("fills a booking with the chosen guest's card, never with the one before", async () => {
    const house = smallHotel({ program: PROGRAM });
    house.add("party.account", {
      name: "Zeki Ak",
      kind: "guest",
      phone: "0532 999 88 77",
    });
    house.add("party.account", {
      name: "Ayla Er",
      kind: "guest",
      phone: "0532 111 22 33",
    });
    house.add("party.account", { name: "Can Su", kind: "guest" });
    let hold: Promise<void> | undefined;
    show(house, { view: "booking-new" }, (channel) =>
      channel === "party.account:get" ? hold : undefined
    );
    await screen.findByRole("combobox", { name: /^Ad soyad/ });
    const phone = (): string => boxOf(/^Telefon/).value.replace(/\D/g, "");
    await pick(/^Kayıtlı misafir/, /^Zeki Ak/);
    await waitFor(() => expect(boxOf(/^Ad soyad/).value).toBe("Zeki Ak"));
    expect(phone()).toMatch(/5329998877$/);

    // While the new card is read nothing of the old one stands, and nothing is saved.
    let letGo = (): void => undefined;
    hold = new Promise((resolve) => {
      letGo = resolve;
    });
    await pick(/^Kayıtlı misafir/, /^Ayla Er/);
    expect([boxOf(/^Ad soyad/).value, phone()]).toEqual(["", ""]);
    expect(isHeld("Rezervasyonu kaydet")).toBe(true);
    // The first one's answer comes after another was chosen: it fills nothing.
    hold = undefined;
    await pick(/^Kayıtlı misafir/, /^Can Su/);
    await waitFor(() => expect(boxOf(/^Ad soyad/).value).toBe("Can Su"));
    letGo();
    await Promise.resolve();
    expect([boxOf(/^Ad soyad/).value, phone()]).toEqual(["Can Su", ""]);

    // What was typed by hand stays; the rest follows the guest.
    write(/^Ad soyad/, "Ayla Er (eşi arayacak)");
    await pick(/^Kayıtlı misafir/, /^Ayla Er/);
    await waitFor(() => expect(phone()).toMatch(/5321112233$/));
    expect(boxOf(/^Ad soyad/).value).toBe("Ayla Er (eşi arayacak)");
  });

  it("moves lines to no account the search has taken off the list", async () => {
    const house = smallHotel({ program: PROGRAM });
    const booking = house.book([house.want(house.standard, 0, 3)]);
    house.checkIn(booking, house.rooms[0]);
    const other = house.book([house.want(house.standard, 0, 3)], {
      contactName: "Zeki Ak",
    });
    house.checkIn(other, house.rooms[1], [house.person("Zeki Ak")]);
    house.days(1);
    house.call("folio.postNights");
    const [account] = house.call<[{ id: string }]>("folio.ofBooking", {
      booking: booking.id,
    });
    show(house, { view: "account", id: account.id });
    fireEvent.click((await screen.findAllByRole("checkbox"))[0] as HTMLElement);
    press("Taşı");
    // The dialog's own button waits until the accounts are read.
    await screen.findByRole("dialog");
    await waitFor(() =>
      expect(isHeld("Taşı", screen.getByRole("dialog"))).toBe(false)
    );
    await pick(/^Taşınacak hesap/, /Zeki Ak/);
    write(/^Hesap ara/, "bulunmayan");
    await screen.findByText(/^Başka açık hesap yok/);
    const dialog = screen.getByRole("dialog");
    fireEvent.click(
      Array.from(dialog.querySelectorAll("button")).find(
        ({ textContent }) => textContent === "Taşı"
      ) as HTMLElement
    );
    await screen.findByText("Taşınacak hesabı seçin.");
    expect(screen.queryByText("Hareketler taşındı.")).toBeNull();
  });

  it("says a chosen room is not free on the new days", async () => {
    const house = smallHotel({ program: PROGRAM });
    const [room] = house.rooms;
    house.checkIn(house.book([house.want(house.standard, 0, 1)]), room);
    show(house, {
      view: "booking-new",
      start: {
        arrivalOn: on(0),
        departureOn: on(1),
        roomType: house.standard.id,
        room: room.id,
      },
    });
    await screen.findByText("Seçilen oda bu tarihlerde boş değil");
  });
});
