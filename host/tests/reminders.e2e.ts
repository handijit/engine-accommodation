// A reminder in the built host: the sample's own is ticked off on Bugün and taken back, one is
// written in the table of a guest's card, changed in its cell and ticked off there.
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { button, menu, openRow } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const look = async (page: Page, name: string): Promise<void> => {
  const to = process.env["LOOK"];
  if (to === undefined) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${to}/${name}.png`, fullPage: true });
};

test("what the desk is to do", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Deniz Otel", isSample: true });
  await menu(page, "Bugün");
  // Pages stay open in their tabs: only what is on the screen counts.
  const shown = (text: string): Locator =>
    page.getByText(text).filter({ visible: true });
  const sample = shown("Kapora dekontunu iste");
  await expect(sample).toBeVisible();
  await look(page, "hatirlatma-bugun");
  await button(page, "Yapıldı").first().click();
  await expect(sample).toBeHidden();
  await button(page, "Geri al").click();
  await expect(sample).toBeVisible();

  await menu(page, "Misafirler");
  await openRow(page, /Ayşe Yılmaz/);
  await button(page, "Hatırlatma ekle").click();
  const card = page.getByTestId("reminders");
  const line = card.getByRole("row").last();
  // A new row stands open at its first field.
  await line.getByRole("textbox").first().fill("Doğum günü pastasını sor");
  await look(page, "hatirlatma-satir");
  await page.keyboard.press("Enter");
  // The row is saved by itself once it is left.
  await page.getByRole("heading").first().click();
  await expect(button(page, /Doğum günü pastasını sor: Yapıldı/)).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await look(page, "hatirlatma-kart");
  await card.getByRole("button", { name: /Doğum günü pastasını sor$/ }).click();
  await card.getByRole("textbox").first().fill("Pastayı sipariş et");
  await page.keyboard.press("Enter");
  await expect(button(page, /Pastayı sipariş et: Yapıldı/)).toBeVisible();
  await menu(page, "Bugün");
  await expect(shown("Pastayı sipariş et")).toBeVisible();
  await menu(page, "Misafirler");
  await openRow(page, /Ayşe Yılmaz/);
  await button(page, /Pastayı sipariş et: Yapıldı/).click();
  await expect(shown("Bekleyen hatırlatma yok.")).toBeVisible();
  await app.close();
});
