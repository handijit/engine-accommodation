// A site's list in the built host (program-docs ux/accommodation.md): chosen as a file, its columns
// and rooms matched, what is new taken, the same list taken again, and the full nights told.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  answerDialogs,
  button,
  choose,
  dialog,
  field,
  menu,
  more,
  tab,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

const look = async (page: Page, name: string): Promise<void> => {
  const to = process.env["LOOK"];
  if (to === undefined) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${to}/${name}.png` });
};
const dayFrom = (days: number): string =>
  new Date(Date.now() + 3 * 3_600_000 + days * 86_400_000)
    .toISOString()
    .slice(0, 10)
    .split("-")
    .reverse()
    .join(".");
const HEADERS =
  "Rezervasyon no;Misafir;Giriş;Çıkış;Oda tipi;Toplam;Durum;Telefon";

test("a site's list", async () => {
  test.setTimeout(180_000);
  const folder = mkdtempSync(join(tmpdir(), "kanal-"));
  const file = join(folder, "liste.csv");
  const calendar = join(folder, "takvim.ics");
  const write = (rows: readonly string[]): void => {
    writeFileSync(file, `\uFEFF${[HEADERS, ...rows].join("\r\n")}\r\n`);
  };
  const row = (
    reference: string,
    [from, to]: readonly [number, number],
    total: string,
    status = "Onaylandı"
  ): string =>
    `${reference};Misafir ${reference};${dayFrom(from)};${dayFrom(to)};Double Room;${total};${status};0532 111 22 33`;
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Deniz Otel", isSample: true });
  await answerDialogs(app, { open: file, save: calendar });

  await test.step("a channel is added", async () => {
    await menu(page, "Rezervasyonlar");
    await tab(page, /^Kanallar/);
    await look(page, "kanal-liste");
    await button(page, "Yeni kanal").first().click();
    await look(page, "kanal-yeni");
    await field(dialog(page), "Kanalın adı").fill("Tatil Sitesi");
    await button(dialog(page), "Kaydet").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  const takeList = async (): Promise<void> => {
    await menu(page, "Rezervasyonlar");
    await tab(page, /^Kanallar/);
    await button(page, "Tatil Sitesi: listeyi al").click();
    await button(page, "Dosya seç").click();
    await expect(page.getByTestId("channel-import")).toContainText("liste.csv");
  };
  const next = () => button(page, "İleri").click();

  await test.step("its list is taken", async () => {
    write([
      row("A-1", [40, 42], "5.000,00"),
      row("A-2", [41, 44], "7.500,00"),
      row("A-3", [41, 43], "5.000,00", "İptal"),
    ]);
    await takeList();
    await look(page, "kanal-al-1");
    await next();
    await look(page, "kanal-al-2");
    await choose(page, "Double Room", /./);
    await next();
    await expect(page.getByTestId("channel-import")).toContainText("Yeni (2)");
    await look(page, "kanal-al-3");
    await button(page, "2 rezervasyonu al").click();
    await expect(page.getByText("Liste alındı: 2 yeni.")).toBeVisible();
    await look(page, "kanal-alindi");
  });

  await test.step("taken again it brings only what changed", async () => {
    write([
      row("A-1", [40, 42], "5.000,00"),
      row("A-2", [41, 45], "10.000,00"),
      row("A-3", [41, 43], "5.000,00", "İptal"),
    ]);
    await takeList();
    await next();
    // The room's name was learnt.
    await next();
    await expect(page.getByTestId("channel-import")).toContainText("Şimdi:");
    await look(page, "kanal-al-degisen");
    await button(page, "1 rezervasyonu al").click();
    await expect(page.getByText("Liste alındı: 1 değişen.")).toBeVisible();
  });

  await test.step("a site's calendar file is taken", async () => {
    const at = (offset: number): string =>
      dayFrom(offset).split(".").reverse().join("");
    const event = (uid: string, from: number, to: number, summary: string) =>
      `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART;VALUE=DATE:${at(from)}\r\nDTEND;VALUE=DATE:${at(to)}\r\nSUMMARY:${summary}\r\nEND:VEVENT\r\n`;
    writeFileSync(
      calendar,
      `BEGIN:VCALENDAR\r\n${event("T-1", 60, 62, "Reserved")}${event("T-2", 65, 68, "CLOSED - Not available")}END:VCALENDAR\r\n`
    );
    await menu(page, "Rezervasyonlar");
    await tab(page, /^Kanallar/);
    await button(page, "Tatil Sitesi: listeyi al").click();
    await answerDialogs(app, { open: calendar, save: calendar });
    await button(page, "Takvim dosyası seç").click();
    await expect(page.getByTestId("channel-import")).toContainText(
      "takvim.ics"
    );
    await look(page, "kanal-takvim-1");
    await next();
    await choose(page, "takvim", /./);
    await next();
    await look(page, "kanal-takvim-3");
    await button(page, "1 rezervasyonu al").click();
    await expect(page.getByText("Liste alındı: 1 yeni.")).toBeVisible();
  });

  await test.step("the full nights are told and saved", async () => {
    await more(page, "Kanallarda kapatılacak geceler");
    await expect(page.getByTestId("channel-close")).toBeVisible();
    await look(page, "kanal-kapat");
    await button(page, /takvim dosyası$/)
      .first()
      .click();
    await expect
      .poll(() => {
        try {
          return readFileSync(calendar, "utf8");
        } catch {
          return "";
        }
      })
      .toContain("BEGIN:VCALENDAR");
  });
  await app.close();
});
