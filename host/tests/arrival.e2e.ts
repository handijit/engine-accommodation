// The arrival typed with real keys: the browser tells every part as a date of its own, 31 February as
// none, and the stay keeps its nights.
import { expect, test } from "@playwright/test";

import { dialog, field, menu } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("a stay keeps its nights while its arrival is typed", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Deniz Otel", isSample: true });
  await menu(page, "Doluluk takvimi");
  await page.keyboard.press("F2");
  const arrival = field(dialog(page), "Giriş");
  const departure = dialog(page).getByLabel(/^Çıkış/);
  const type = async (which: typeof arrival, keys: string): Promise<void> => {
    await which.focus();
    await page.keyboard.type(keys);
  };
  await type(arrival, "02022027");
  await type(departure, "04022027");
  await type(arrival, "31102026");
  await departure.focus();
  await expect(arrival).toHaveValue("2026-10-31");
  await expect(departure).toHaveValue("2026-11-02");
  await type(arrival, "28122026");
  await expect(departure).toHaveValue("2026-12-30");
  await app.close();
});
