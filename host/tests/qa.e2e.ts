// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The engine adds its screens, dialogs and tasks (program-docs ux/) here.
import { join } from "node:path";

import {
  assertQaPassed,
  defineQa,
  electronHooks,
  runQa,
} from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { PROGRAM } from "../program";
import { menu, openRow, settings } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

/** qa hands its structural page; the program's page is Playwright's. */
const asPage = (page: QaPage): Page => page as unknown as Page;

const section = (name: string) => ({
  name: `Ayarlar: ${name}`,
  open: (page: QaPage) => settings(asPage(page), name),
});

const click = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).first().click();
const tab = (page: Page, name: RegExp) =>
  page.getByRole("tab", { name }).first().click();
/** A menu item on one of its tabs. */
const on =
  (item: string, name: RegExp) =>
  async (page: QaPage): Promise<void> => {
    await menu(asPage(page), item);
    await tab(asPage(page), name);
  };
/** The page of the first row of a menu item's list with `text`, on one of the list's tabs. */
const opening =
  (item: string, listTab: RegExp, text: RegExp) =>
  async (page: QaPage): Promise<void> => {
    await on(item, listTab)(page);
    await openRow(asPage(page), text);
  };
const dialog = (name: string) => ({
  name,
  open: (page: QaPage) => click(asPage(page), name),
});
/** A dialog under the record's "Diğer işlemler". */
const more = (name: string) => ({
  name,
  open: async (page: QaPage) => {
    await click(asPage(page), "Diğer işlemler");
    await asPage(page).getByRole("menuitem", { name, exact: true }).click();
  },
});
const REPORTS = [
  "Doluluk",
  "Gelecek rezervasyonlar",
  "İptal ve gelmedi",
  "Ülkeye göre misafir",
];

/** Every screen of the engine, with its tabs and dialogs. */
const ROUTES = [
  { name: "Bugün", open: { menu: "Bugün" } },
  { name: "Doluluk takvimi", open: { menu: "Doluluk takvimi" } },
  {
    name: "Rezervasyonlar",
    open: { menu: "Rezervasyonlar" },
    tabs: [
      "Opsiyon",
      "Kesin",
      "Bugün gelecek",
      "İptal ve gelmedi",
      "Tümü",
      "Kurallar",
    ],
  },
  {
    name: "Yeni rezervasyon",
    open: async (page: QaPage) => {
      await menu(asPage(page), "Rezervasyonlar");
      await click(asPage(page), "Yeni rezervasyon");
    },
  },
  {
    name: "Rezervasyon",
    open: opening("Rezervasyonlar", /^Kesin/, /Örnek Mühendislik/),
    tabs: ["Özet", "Odalar", "Konaklayanlar"],
    dialogs: [
      more("Düzenle"),
      more("Mesaj yaz"),
      more("Oda ekle"),
      more("İptal et"),
    ],
  },
  {
    name: "Konaklayanlar",
    open: { menu: "Konaklayanlar" },
    tabs: ["Gelecekler", "İçeride", "Çıkacaklar", "Kimlik bildirimi", "Tümü"],
    dialogs: [dialog("Odaları ata")],
  },
  {
    name: "Giriş",
    open: async (page: QaPage) => {
      await on("Konaklayanlar", /^Gelecekler/)(page);
      await asPage(page)
        .getByRole("button", { name: /: Giriş yap$/ })
        .first()
        .click();
    },
  },
  {
    name: "Misafirler",
    open: { menu: "Misafirler" },
    tabs: ["Misafirler", "Firmalar", "Acentalar", "Borçlular"],
    dialogs: [dialog("Yeni misafir")],
  },
  {
    name: "Misafir",
    open: opening("Misafirler", /^Misafirler/, /Ayşe Yılmaz/),
    tabs: ["Özet", "Hesap"],
    dialogs: [more("Düzenle"), more("Tercihleri yaz")],
  },
  {
    name: "Odalar",
    open: { menu: "Odalar" },
    tabs: ["Odalar", "Oda tipleri", "Satış dışı odalar"],
    dialogs: [dialog("Yeni oda")],
  },
  {
    name: "Fiyatlar",
    open: { menu: "Fiyatlar" },
    tabs: ["Fiyatlar", "Ek hizmetler", "Kurallar"],
  },
  { name: "Raporlar", open: { menu: "Raporlar" } },
  ...REPORTS.map((name) => ({
    name: `Rapor: ${name}`,
    open: async (page: QaPage) => {
      await menu(asPage(page), "Raporlar");
      await asPage(page).getByText(name, { exact: true }).first().click();
    },
  })),
  ...["Firma", "Örnek veri", "Yedekleme", "Lisans"].map(section),
];

test("QA gates", async () => {
  test.setTimeout(30 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: ROUTES,
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report"),
    checks: ["tour"],
  });
  await app.close();
  assertQaPassed(report);
});

// Every button of every screen, a few screens at a time: pressing them changes the data, so each
// group starts on a sample of its own. What a button does depends on neither theme nor size.
const GROUP = 5;
for (let from = 0; from < ROUTES.length; from += GROUP) {
  const group = ROUTES.slice(from, from + GROUP);
  test(`QA buttons: ${group.map(({ name }) => name).join(", ")}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app, page } = await launchHost();
    await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
    const qa = defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      routes: group,
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
    });
    const report = await runQa(page, qa, {
      out: join(import.meta.dirname, `../qa-report/buttons-${from / GROUP}`),
      checks: ["buttons"],
    });
    await app.close();
    assertQaPassed(report);
  });
}

test("QA guided tours", async () => {
  test.setTimeout(10 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
    viewports: [{ width: 1280, height: 800 }],
    themes: ["light"],
    // Every tour Yardım lists, run to its end: a step whose target is not found is a finding.
    tours: {
      open: (each) =>
        asPage(each).getByText("Yardım", { exact: true }).first().click(),
    },
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report/tours"),
    checks: ["tours"],
  });
  await app.close();
  assertQaPassed(report);
});

test("QA gates of the read-only program", async () => {
  test.setTimeout(30 * 60_000);
  const { app, page } = await launchReadOnlyHost("Demir Ticaret");
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: [
      { name: "Bugün", open: { menu: "Bugün" } },
      ...["Firma", "Yedekleme", "Lisans"].map(section),
    ],
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report/read-only"),
    // Its buttons are the shell test's: which are greyed, which stay open.
    checks: ["tour"],
  });
  await app.close();
  assertQaPassed(report);
});
