// The rooms' keeping in the built host (program-docs ux/accommodation.md G8): the morning's rooms
// are given out and a clean one is marked, within the presses the document gives; a fault closes a
// room, a found thing is handed over with its paper, and the day's lists are printed.
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { button, dialog, field, menu, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const closed = (page: Page) => expect(page.getByRole("dialog")).toHaveCount(0);
const isPrintable = async (page: Page): Promise<void> => {
  await expect(button(dialog(page), "Yazdır")).toBeEnabled();
  await page.keyboard.press("Escape");
  await closed(page);
};
const look = async (page: Page, name: string): Promise<void> => {
  const to = process.env["LOOK"];
  if (to === undefined) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${to}/${name}.png` });
};

test("the rooms of a day", async () => {
  test.setTimeout(180_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Deniz Otel", isSample: true });
  const board = page.getByTestId("rooms-board");
  const card = (room: string): Locator =>
    board.getByText(room, { exact: true }).filter({ visible: true }).first();

  await test.step("G8: the rooms are given out, a clean one is marked", async () => {
    await menu(page, "Kat hizmetleri");
    await expect(board).toBeVisible();
    await look(page, "kat-pano");
    // Budget 5: Bugünü dağıt, Dağıt, the room, Kaydet.
    await button(page, "Bugünü dağıt").click();
    await look(page, "kat-dagit");
    await button(dialog(page), "Dağıt").click();
    await closed(page);
    await card("105").click();
    await look(page, "kat-oda");
    await button(dialog(page), "Kaydet").click();
    await closed(page);
    await expect(page.getByText("Oda 105: temiz.")).toBeVisible();
  });

  await test.step("a fault closes the room", async () => {
    await card("305").click();
    await dialog(page).getByRole("radio", { name: "Arızalı" }).click();
    await field(dialog(page), "Ne arızalı").fill("Musluk akıtıyor");
    await look(page, "kat-ariza");
    await button(dialog(page), "Kaydet").click();
    await closed(page);
    await expect(board).toContainText("Musluk akıtıyor");
  });

  await test.step("a found thing is handed over", async () => {
    await tab(page, /^Kayıp eşya/);
    await look(page, "kat-kayip");
    await button(page, /: Teslim et$/)
      .first()
      .click();
    await field(dialog(page), "Teslim alan").fill("Zeynep Demir");
    await button(dialog(page), "Teslim et").click();
    await closed(page);
    await button(page, "Tutanağı yazdır").first().click();
    await look(page, "kat-tutanak");
    await isPrintable(page);
  });

  await test.step("the day's lists are printed", async () => {
    // The page comes back with the tab it was left on.
    await menu(page, "Kat hizmetleri");
    await tab(page, /^Odalar/);
    await button(page, "Temizlik listesini yazdır").click();
    await look(page, "kat-liste");
    await isPrintable(page);
    await menu(page, "Konaklayanlar");
    await tab(page, /^Kahvaltı/);
    await look(page, "kahvalti");
    await button(page, "Listeyi yazdır").click();
    await look(page, "kahvalti-liste");
    await isPrintable(page);
    await tab(page, /^İçeride/);
    await button(page, "Konaklayan listesini yazdır").click();
    await look(page, "konaklayan-liste");
    await isPrintable(page);
    await menu(page, "Personel");
    await look(page, "personel");
    await menu(page, "Bugün");
    await look(page, "bugun");
  });
  await app.close();
});
