// The night of a hotel in the built host (program-docs ux/accommodation.md G7): a guest who comes
// for the night before, what was served yesterday, and the day that is over closed within the
// presses the document gives.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { ask, button, choose, dialog, field, menu, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

type Room = {
  readonly id: string;
  readonly booking: string;
  readonly name: string;
};
type Day = {
  readonly day: string;
  readonly arrivals: readonly Room[];
  readonly departures: readonly Room[];
};
const look = async (page: Page, name: string): Promise<void> => {
  const to = process.env["LOOK"];
  if (to === undefined) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${to}/${name}.png` });
};

test("the night of a hotel", async () => {
  test.setTimeout(180_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Deniz Otel", isSample: true });

  await test.step("a guest of yesterday's booking is asked which night", async () => {
    await menu(page, "Konaklayanlar");
    await tab(page, /^Gelecekler/);
    const { arrivals } = await ask<Day>(page, "nightaudit.read");
    await button(page, new RegExp(`${arrivals[0]?.name ?? ""}.*: Giriş yap$`))
      .or(button(page, /: Giriş yap$/))
      .first()
      .click();
    const night = page.getByRole("radiogroup", { name: "Hangi gece?" });
    await expect(night).toBeVisible();
    await night.getByRole("radio", { name: "Bu gece" }).click();
    await look(page, "giris-bu-gece");
    await night.getByRole("radio", { name: "Önceki gece" }).click();
    await look(page, "giris-onceki-gece");
    await menu(page, "Bugün");
    await button(dialog(page), "Kaydetmeden devam et").click({
      timeout: 3_000,
    });
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  await test.step("what was served yesterday goes on its day", async () => {
    await menu(page, "Konaklayanlar");
    await tab(page, /^İçeride/);
    await button(page, /: Hesaba ekle$/)
      .first()
      .click();
    await choose(dialog(page), "Ne", /kendim yazacağım/);
    await field(dialog(page), "Açıklama").fill("Gece minibarı");
    await field(dialog(page), "Birim fiyat (KDV dahil)").fill("120");
    await dialog(page).getByRole("radio", { name: /^Dün/ }).click();
    await look(page, "hizmet-gunu");
    await button(dialog(page), "Ekle").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  await test.step("a day with somebody missing does not close", async () => {
    await menu(page, "Bugün");
    await look(page, "bugun-gunu-kapat");
    await button(page, /Günü kapat/)
      .first()
      .click();
    await expect(page.getByTestId("close-day")).toContainText("Gelmeyenler");
    await look(page, "gun-misafirler");
    await button(page, "İleri").click();
    await expect(page.getByTestId("close-day")).toContainText(
      "sonuçlanmadan gün kapanmaz"
    );
  });

  let closedDay = "";
  await test.step("G7: the day is closed", async () => {
    const {
      day: open,
      arrivals,
      departures,
    } = await ask<Day>(page, "nightaudit.read");
    closedDay = open;
    for (const { id } of arrivals)
      await ask(page, "bookings.cancelRoom", {
        bookingRoom: id,
        reason: "Gelmedi",
      });
    for (const { id, booking } of departures) {
      const { rooms } = await ask<{
        rooms: { id: string; stay: string | null }[];
      }>(page, "bookings.detail", { booking });
      const stays = [rooms.find((room) => room.id === id)?.stay];
      const { accounts } = await ask<{
        accounts: { id: string | null; kind: string; left: number }[];
      }>(page, "stays.checkOut.preview", { stays });
      await ask(page, "stays.checkOut", {
        stays,
        payments: accounts
          .filter(({ kind, left }) => kind === "guest" && left > 0)
          .map(({ id: folio, left }) => ({
            folio,
            amount: left,
            method: "card",
          })),
      });
    }
    await menu(page, "Bugün");
    await button(page, /Günü kapat/)
      .first()
      .click();
    await button(page, "İleri").click();
    await look(page, "gun-gelir-kasa");
    // The till is counted on the way, and it comes back here.
    const count = button(page, "Gün sonu yap");
    if (await count.isVisible()) {
      await count.click();
      const { tills } = await ask<{
        tills: { summary: { expected: number } }[];
      }>(page, "treasury.session.read");
      await page
        .getByLabel(/Sayılan tutar/)
        .first()
        .fill(
          String((tills[0]?.summary.expected ?? 0) / 100).replace(".", ",")
        );
      await button(page, "İleri").click();
      await button(page, "Kasayı kapat").click();
      await expect(page.getByTestId("close-day")).toBeVisible();
    }
    // Budget 6 with the till counted: Bugün's line, İleri, İleri, Günü kapat.
    await menu(page, "Bugün");
    await button(page, /Günü kapat/)
      .first()
      .click();
    await button(page, "İleri").click();
    await look(page, "gun-gelir-kasa-2");
    await button(page, "İleri").click();
    await look(page, "gun-ozet");
    await button(page, "Günü kapat").click();
    await expect(button(dialog(page), "Yazdır")).toBeEnabled();
    await look(page, "gun-rapor");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await ask(page, "nightaudit.read")).toBeFalsy();
  });

  await test.step("the closed day is listed, its report printed again", async () => {
    await menu(page, "Hesaplar ve kasa");
    await button(page, "Diğer işlemler").click();
    await page.getByRole("menuitem", { name: "Kapanan günler" }).click();
    await look(page, "kapanan-gunler");
    const search = page.getByPlaceholder(/^Tarih/);
    await search.fill("01.01.2020");
    await expect(page.getByTestId("closed-days").getByRole("cell")).toHaveCount(
      0
    );
    // The month of the day that was closed, whichever it is.
    await search.fill(closedDay.split("-").reverse().slice(1).join("."));
    await page.getByTestId("closed-days").getByRole("cell").first().click();
    await expect(button(dialog(page), "Yazdır")).toBeEnabled();
  });
  await app.close();
});
