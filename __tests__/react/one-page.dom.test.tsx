import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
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
const write = (name: RegExp, value: string): void => {
  fireEvent.change(screen.getByRole("textbox", { name }), {
    target: { value },
  });
};

describe("one page", { timeout: 60_000 }, () => {
  afterEach(cleanup);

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
    press("Rezervasyonu kaydet");
    await screen.findByText("Adını yazın.");
    write(/^Ad soyad/, "Nesrin Aksoy");
    write(/^Kapora/, "300000");
    press("Rezervasyonu kaydet");
    await screen.findAllByText(/en çok .* alınır/);
    expect(house.list("bookings.booking").rows).toEqual([]);
    write(/^Kapora/, "500");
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
});
