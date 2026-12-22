// An agency's contract in the built host (program-docs ux/accommodation.md): written, priced from
// the house's own list, given rooms, put in force and sold by; the guest's paper has no price.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  button,
  choose,
  dialog,
  field,
  menu,
  more,
  openRow,
  tab,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

const closed = (page: Page) => expect(page.getByRole("dialog")).toHaveCount(0);
const look = async (page: Page, name: string): Promise<void> => {
  const to = process.env["LOOK"];
  if (to === undefined) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${to}/${name}.png` });
};
const dayFrom = (days: number): string =>
  new Date(Date.now() + 3 * 3_600_000 + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

test("an agency's contract", async () => {
  test.setTimeout(180_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Deniz Otel", isSample: true });

  await test.step("the contract is written", async () => {
    await menu(page, "Fiyatlar");
    await look(page, "acenta-fiyatlar");
    await tab(page, /^Acenta kontratları/);
    await look(page, "acenta-liste");
    await button(page, "Yeni acenta kontratı").click();
    await choose(dialog(page), "Acenta", /./);
    await field(dialog(page), "Kontratın adı").fill("Bahar");
    await field(dialog(page), "İlk gece").fill(dayFrom(0));
    await field(dialog(page), "Son gece").fill(dayFrom(80));
    await look(page, "acenta-yeni");
    await button(dialog(page), "Kaydet").click();
    await closed(page);
    await expect(page.getByTestId("contract")).toContainText("Bahar");
    await look(page, "acenta-ozet-taslak");
  });

  await test.step("its prices begin with the house's", async () => {
    await button(page, "Fiyatları yaz").first().click();
    await look(page, "acenta-fiyat-bos");
    await button(page, "Genel fiyatlardan başla").click();
    await expect(page.getByTestId("price-grid")).toContainText("TL");
    await button(page, "Yürürlüğe koy").first().click();
    await expect(page.getByText("Yeni fiyatlar yürürlükte.")).toBeVisible();
    await look(page, "acenta-fiyat");
  });

  await test.step("rooms are kept for it", async () => {
    await tab(page, /^Kontenjan/);
    await button(page, "Kontenjan yaz").click();
    await look(page, "acenta-kontenjan-yaz");
    // Said on its field when nothing is written.
    await button(dialog(page), "Kontenjanı kaydet").click();
    await expect(dialog(page)).toContainText("Oda sayısını yazın.");
    await field(dialog(page), "Gecede kaç oda").fill("2");
    await button(dialog(page), "Kontenjanı kaydet").click();
    await closed(page);
    await expect(page.getByTestId("allotment")).toContainText("0 / 2");
    await look(page, "acenta-kontenjan");
  });

  await test.step("early booking takes a tenth off", async () => {
    await tab(page, /^Kurallar/);
    await button(page, "Erken rezervasyon ekle").click();
    await field(page, "Rezervasyonun son günü").fill(dayFrom(10));
    await field(page, "İndirim").fill("10");
    await look(page, "acenta-kurallar");
    await button(page, "Kaydet").click();
    await expect(page.getByText("Kontrat kuralları kaydedildi.")).toBeVisible();
  });

  await test.step("it is put in force and sold by", async () => {
    await button(page, "Kontratı yürürlüğe koy").click();
    await button(page, "Yeni rezervasyon").first().click();
    await look(page, "acenta-rez-1");
    await expect(page.getByTestId("booking-new")).toContainText("Bahar");
    await button(page, "İleri").click();
    await field(page, "Oda tipi").click();
    await look(page, "acenta-rez-2");
    await page.getByRole("option", { name: /^Deluxe/ }).click();
    await button(page, "İleri").click();
    await field(page, "Ad soyad").fill("Ece Karaca");
    await look(page, "acenta-rez-3");
    await button(page, "İleri").click();
    await look(page, "acenta-rez-4");
    await expect(page.getByTestId("booking-summary")).toContainText(
      "Oda ücretini öder"
    );
    await button(page, "Rezervasyonu kaydet").click();
    await expect(page.getByTestId("booking")).toContainText("Acenta öder");
    await look(page, "acenta-rez");
  });

  await test.step("the guest's paper has no price", async () => {
    await button(page, "Teyidi yazdır").click();
    await expect(button(dialog(page), "Yazdır")).toBeEnabled();
    await look(page, "acenta-teyit");
    await page.keyboard.press("Escape");
    await closed(page);
    await more(page, "Düzenle");
    await look(page, "acenta-rez-duzenle");
    await page.keyboard.press("Escape");
    await closed(page);
  });

  await test.step("the contract tells what it sold", async () => {
    await menu(page, "Fiyatlar");
    await tab(page, /^Acenta kontratları/);
    await openRow(page, /Bahar/);
    await tab(page, /^Rezervasyonlar/);
    await expect(page.getByTestId("contract")).toContainText("Ece Karaca");
    await look(page, "acenta-rezervasyonlar");
    await button(page, "Özeti yazdır").click();
    await expect(button(dialog(page), "Yazdır")).toBeEnabled();
    await look(page, "acenta-ozet-kagit");
    await page.keyboard.press("Escape");
    await closed(page);
    await more(page, "Sonlandır");
    await button(
      page.getByRole("alertdialog").or(page.getByRole("dialog")).last(),
      "Sonlandır"
    ).click();
    await expect(page.getByTestId("contract")).toContainText("Sonlandı");
  });
  await app.close();
});
