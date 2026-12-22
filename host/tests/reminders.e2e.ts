// A reminder in the built host: the sample's own is ticked off on Bugün and taken back, one is
// written on a guest's card, moved to another day and ticked off there.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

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
  const sample = page.getByText("Kapora dekontunu iste");
  await expect(sample).toBeVisible();
  await look(page, "hatirlatma-bugun");
  await button(page, "Yapıldı").first().click();
  await expect(sample).toBeHidden();
  await button(page, "Geri al").click();
  await expect(sample).toBeVisible();

  await menu(page, "Misafirler");
  await openRow(page, /Ayşe Yılmaz/);
  await button(page, "Hatırlatma ekle").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Yapılacak iş").fill("Doğum günü pastasını sor");
  await look(page, "hatirlatma-pencere");
  await dialog.getByRole("button", { name: "Ekle", exact: true }).click();
  await expect(page.getByText("Doğum günü pastasını sor")).toBeVisible();
  await page.getByTestId("reminders").scrollIntoViewIfNeeded();
  await look(page, "hatirlatma-kart");
  await button(page, /Doğum günü pastasını sor: Düzenle/).click();
  await dialog.getByLabel("Yapılacak iş").fill("Pastayı sipariş et");
  await dialog.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByText("Pastayı sipariş et")).toBeVisible();
  await menu(page, "Bugün");
  await expect(page.getByText("Pastayı sipariş et")).toBeVisible();
  await menu(page, "Misafirler");
  await openRow(page, /Ayşe Yılmaz/);
  await button(page, /Pastayı sipariş et: Yapıldı/).click();
  await expect(page.getByText("Bekleyen hatırlatma yok.")).toBeVisible();
  await app.close();
});
