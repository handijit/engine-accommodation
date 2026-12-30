// The files kept beside a booking in the built host: one is added, found again after a restart of
// the page, and the tab says no copy of an identity card belongs there.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { answerDialogs, button, menu, openRow, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const look = async (page: Page, name: string): Promise<void> => {
  const to = process.env["LOOK"];
  if (to === undefined) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${to}/${name}.png` });
};

test("a booking's papers", async () => {
  test.setTimeout(120_000);
  const paper = join(mkdtempSync(join(tmpdir(), "belge-")), "dekont.pdf");
  writeFileSync(paper, "%PDF-1.4\n%%EOF\n");
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Deniz Otel", isSample: true });
  await answerDialogs(app, { open: paper, save: paper });

  const toFiles = async (): Promise<void> => {
    await menu(page, "Rezervasyonlar");
    await tab(page, /^Kesin/);
    await openRow(page, /Pelin Sönmez/);
    await tab(page, /^Belgeler/);
  };
  await toFiles();
  await expect(page.getByText(/kopyası saklanmaz/)).toBeVisible();
  await look(page, "ek-bos");
  await button(page, /^Dosya ekle/)
    .first()
    .click();
  await look(page, "ek-ekle");
  await expect(
    page.getByText("dekont", { exact: false }).filter({ visible: true }).first()
  ).toBeVisible();
  await menu(page, "Misafirler");
  await toFiles();
  await expect(
    page.getByText("dekont", { exact: false }).filter({ visible: true }).first()
  ).toBeVisible();
  await look(page, "ek-dolu");
  await app.close();
});
