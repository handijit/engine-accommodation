// The money of a house's day, driven in the built host as a user does (program-docs
// ux/accommodation.md): a kapora and the confirmation, an extra on a room, a guest who pays and
// leaves with an invoice, an agency's invoice, an expense, the day's end. The main tasks are done
// within the presses the document gives them.
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import {
  ask,
  button,
  choose,
  dialog,
  field,
  menu,
  openRow,
  row,
  slow,
  tab,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

type Rows = { readonly rows: readonly Readonly<Record<string, unknown>>[] };

/** Presses, counted: a task's budget is what a user presses, typing left out. */
const presses = (budget: number) => {
  let count = 0;
  return {
    press: async (target: Locator): Promise<void> => {
      count += 1;
      await target.click();
    },
    within: () => expect(count).toBeLessThanOrEqual(budget),
  };
};
const closed = (page: Page) => expect(page.getByRole("dialog")).toHaveCount(0);
/** The paper stands in the preview, ready for the printer; the test does not print it. */
const isPrintable = async (page: Page): Promise<void> => {
  await expect(button(dialog(page), "Yazdır")).toBeEnabled();
  await page.keyboard.press("Escape");
  await closed(page);
};

test("the money of a day", async () => {
  test.setTimeout(240_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Deniz Otel", isSample: true });

  await test.step("G2: a kapora, the booking confirmed, the confirmation printed", async () => {
    await menu(page, "Rezervasyonlar");
    await tab(page, /^Opsiyon/);
    await openRow(page, /RZ-/);
    const { press, within } = presses(5);
    await press(page.getByRole("tab", { name: "Hesap" }));
    await press(button(page, "Kapora al"));
    await field(dialog(page), "Tutar").fill("1500");
    await press(button(dialog(page), "Tahsil et"));
    await closed(page);
    await expect(row(page, /HS-/)).toContainText("1.500,00 TL");
    await press(button(page, "Kesinleştir"));
    await expect(page.getByText("Rezervasyon kesinleşti.")).toBeVisible();
    await press(button(page, "Teyidi yazdır"));
    within();
    await isPrintable(page);
  });

  await test.step("G4: an extra on a room that is in", async () => {
    await menu(page, "Konaklayanlar");
    await tab(page, /^İçeride/);
    const { press, within } = presses(4);
    await press(button(page, /: Hesaba ekle$/).first());
    await press(field(dialog(page), "Ne"));
    await press(page.getByRole("option").first());
    const price = field(dialog(page), "Birim fiyat (KDV dahil)");
    if ((await price.inputValue()) === "") await price.fill("120");
    await press(button(dialog(page), "Ekle"));
    within();
    await closed(page);
    await expect(page.getByText("Hesaba eklendi.")).toBeVisible();
  });

  await test.step("G5: the guest pays, leaves and takes the invoice", async () => {
    await tab(page, /^Çıkacaklar/);
    const { press, within } = presses(6);
    await press(button(page, /: Çıkış yap$/).first());
    await press(button(dialog(page), "Tahsil et ve çıkış yap"));
    await closed(page);
    await press(button(page, "Faturayı aç"));
    await press(button(page, "Faturayı kes"));
    await expect(page.getByText("Fatura kesildi.")).toBeVisible();
    // The lodging tax stands among the amounts by its name.
    await expect(
      page
        .getByText(/^Konaklama vergisi/i)
        .filter({ visible: true })
        .first()
    ).toBeVisible();
    await press(button(page, /^(Faturayı y|Y)azdır$/).first());
    within();
    await isPrintable(page);
  });

  await test.step("G9: the invoice of an agency's closed account", async () => {
    await menu(page, "Hesaplar ve kasa");
    await tab(page, /^Kapalı/);
    await openRow(page, /Örnek Tur/);
    const { press, within } = presses(4);
    await press(
      button(page, /^SFT/)
        .or(page.getByRole("link", { name: /^SFT/ }))
        .first()
    );
    await press(button(page, /^(Faturayı y|Y)azdır$/).first());
    within();
    await isPrintable(page);
  });

  await test.step("an expense is in the book", async () => {
    await menu(page, "Hesaplar ve kasa");
    await tab(page, /^Gelir-gider defteri/);
    await button(page, "Yeni gider ya da gelir").first().click();
    const box = dialog(page);
    await field(box, "Türü").click();
    await page.getByRole("option").first().click();
    await field(box, "Tutar").fill("640");
    await field(box, "Açıklama").fill("Fırın");
    await button(box, "Kaydet").click();
    await closed(page);
    const { rows } = await ask<Rows>(page, "billing.payment:list", {
      search: "Fırın",
      limit: 5,
    });
    expect(rows).toHaveLength(1);
  });

  await test.step("who leaves before the booking is answered stays where they went", async () => {
    await slow(app, "bookings.create", 1_500);
    await menu(page, "Rezervasyonlar");
    await button(page, "Yeni rezervasyon").first().click();
    await choose(page, "Oda tipi", /[1-9] boş/);
    await expect(field(page, "Tutar (KDV dahil)")).not.toHaveValue("");
    await field(page, "Ad soyad").fill("Nesrin Aksoy");
    await field(page, "Kapora").fill("750");
    await button(page, "Rezervasyonu kaydet").click();
    await menu(page, "Odalar");
    await expect(page.getByText("750,00 TL kapora alındı.")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Odalar" }).first()
    ).toBeVisible();
  });

  await test.step("the day is closed with what was counted", async () => {
    await menu(page, "Hesaplar ve kasa");
    await tab(page, /^Kasa/);
    await button(page, "Gün sonu").first().click();
    await page
      .getByLabel(/Sayılan tutar/)
      .filter({ visible: true })
      .first()
      .fill("1000");
    await page
      .getByLabel(/Fark nedeni/)
      .filter({ visible: true })
      .first()
      .fill("Bankaya yatırıldı");
    await button(page, "Kasayı kapat").click();
    // So large a gap is asked about once more.
    const asked = page.getByRole("dialog", { name: "Kaydetmeden önce" });
    await expect(asked).toContainText("kasada olması gerekenden");
    await asked.getByRole("button", { name: "Evet, yine de" }).click();
    await button(page, "Geçmiş gün sonları")
      .or(page.getByRole("tab", { name: /^Kasa/ }))
      .first()
      .waitFor();
    const { rows } = await ask<Rows>(page, "treasury.session.list", {
      limit: 5,
    });
    expect(rows[0]).toMatchObject({
      counted: 100_000,
      note: "Bankaya yatırıldı",
    });
  });
  await app.close();
});
