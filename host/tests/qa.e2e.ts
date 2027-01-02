// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The engine adds its screens, dialogs and tasks (program-docs ux/) here.
import { join } from "node:path";

import {
  assertQaPassed,
  DEFAULT_ALLOW,
  DEFAULT_TERMS,
  defineQa,
  electronHooks,
  engineOf,
  keepScreenList,
  runQa,
} from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { PROGRAM } from "../program";
import { pressedOf } from "./buttons";
import { menu as press, openRow, settings } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

/** The engine's own folder, and the folder of the runs' reports. */
const ROOT = join(import.meta.dirname, "../..");
const REPORTS_FOLDER = join(import.meta.dirname, "../qa-report");
const ENGINE = engineOf(ROOT);

/** Leaves a half-filled screen; it names no screen itself, as "Aç" does not. */
const LEAVE = "Sil ve çık";

/** qa hands its structural page; the program's page is Playwright's. */
const asPage = (page: QaPage): Page => page as unknown as Page;

/** A screen left with something entered on it asks first. */
const answerLeaving = async (page: Page): Promise<void> => {
  // The question is drawn with the next frame.
  await page.waitForTimeout(50);
  const leave = page.getByRole("button", { name: LEAVE });
  if (await leave.isVisible()) await leave.click();
};
const menu = async (page: Page, item: string): Promise<void> => {
  await press(page, item);
  await answerLeaving(page);
};

const section = (name: string) => ({
  name: `Ayarlar: ${name}`,
  open: async (page: QaPage) => {
    await menu(asPage(page), "Ayarlar");
    await settings(asPage(page), name);
  },
});

const click = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).first().click();
/** A tab of a list; the rules of the one left ask as a screen does. */
const tab = async (page: Page, name: RegExp): Promise<void> => {
  await page.getByRole("tab", { name }).first().click();
  await answerLeaving(page);
};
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
/** An account's closing: its next step is the page's own button, else it is in the menu. */
const closing = {
  name: "Kapat ve fatura",
  open: async (page: QaPage) => {
    const next = asPage(page)
      .getByRole("button", { name: closing.name, exact: true })
      .first();
    if (await next.isVisible()) await next.click();
    else await more(closing.name).open(page);
  },
};
/** A page behind a list page's "Diğer işlemler". */
const under = (item: string, name: string) => async (page: QaPage) => {
  await menu(asPage(page), item);
  await more(name).open(page);
};
/** A dialog a row's own button opens. */
const onRow = (name: string) => ({
  name,
  open: (page: QaPage) =>
    asPage(page)
      .getByRole("button", { name: new RegExp(`: ${name}$`) })
      .first()
      .click(),
});
/** A dialog for the lines picked on an account. */
const onLine = (name: string) => ({
  name,
  open: async (page: QaPage) => {
    await asPage(page).getByRole("checkbox").first().check();
    await click(asPage(page), name);
  },
});
const REPORTS = [
  "Doluluk",
  "Gelecek rezervasyonlar",
  "İptal ve gelmedi",
  "Ülkeye göre misafir",
  "Gelir",
  "Tahsilat ve kasa",
  "Açık hesaplar",
  "Sezon özeti",
  "Acenta satışları",
];

/**
 * Every screen of the engine, with its tabs and dialogs. A menu item comes back on the tab it was
 * left on: a page with tabs is opened on its first by name.
 */
const ROUTES = [
  { name: "Bugün", open: { menu: "Bugün" } },
  { name: "Doluluk takvimi", open: { menu: "Doluluk takvimi" } },
  {
    name: "Rezervasyonlar",
    open: on("Rezervasyonlar", /^Opsiyon/),
    tabs: [
      "Opsiyon",
      "Kesin",
      "Bugün gelecek",
      "İptal ve gelmedi",
      "Tümü",
      "Kanallar",
      "Kurallar",
    ],
  },
  {
    name: "Kanallar",
    open: on("Rezervasyonlar", /^Kanallar/),
    dialogs: [dialog("Yeni kanal"), onRow("sil")],
  },
  {
    name: "Kanal listesi al",
    open: under("Rezervasyonlar", "Kanal listesi al"),
  },
  {
    name: "Kanallarda kapatılacak geceler",
    open: under("Rezervasyonlar", "Kanallarda kapatılacak geceler"),
  },
  {
    name: "Yeni rezervasyon",
    // The button is the bookings' tabs'.
    open: async (page: QaPage) => {
      await on("Rezervasyonlar", /^Opsiyon/)(page);
      await click(asPage(page), "Yeni rezervasyon");
    },
  },
  {
    name: "Rezervasyon",
    open: opening("Rezervasyonlar", /^Kesin/, /Örnek Mühendislik/),
    tabs: ["Özet", "Odalar", "Hesap", "Konaklayanlar", "Belgeler"],
    dialogs: [
      more("Düzenle"),
      more("Mesaj yaz"),
      more("Oda ekle"),
      more("İptal et"),
    ],
  },
  {
    name: "Konaklayanlar",
    open: on("Konaklayanlar", /^Gelecekler/),
    tabs: [
      "Gelecekler",
      "İçeride",
      "Çıkacaklar",
      "Kahvaltı",
      "Kimlik bildirimi",
      "Tümü",
    ],
    dialogs: [dialog("Odaları ata")],
  },
  {
    name: "Konaklayanlar: İçeride",
    open: on("Konaklayanlar", /^İçeride/),
    dialogs: [onRow("Hesaba ekle"), onRow("Çıkış yap")],
  },
  {
    name: "Hesaplar ve kasa",
    open: on("Hesaplar ve kasa", /^Açık hesaplar/),
    tabs: [
      "Açık hesaplar",
      "Kapalı",
      "Faturalar",
      "Kasa",
      "Gelir-gider defteri",
    ],
    dialogs: [
      dialog("Tahsil et"),
      more("Ödeme yap"),
      more("Yeni gider ya da gelir"),
    ],
  },
  {
    name: "Hesap",
    open: opening("Hesaplar ve kasa", /^Açık/, /HS-/),
    dialogs: [
      dialog("Tahsil et"),
      more("Hesaba ekle"),
      more("İndirim yap"),
      more("Kim ödeyecek"),
      closing,
      onRow("Düzelt"),
      onLine("Taşı"),
      onLine("Böl"),
    ],
  },
  {
    name: "Kapalı hesap",
    open: opening("Hesaplar ve kasa", /^Kapalı/, /Örnek Tur/),
  },
  {
    name: "Fatura",
    open: opening("Hesaplar ve kasa", /^Faturalar/, /SFT/),
  },
  {
    name: "Kat hizmetleri",
    open: on("Kat hizmetleri", /^Odalar/),
    tabs: ["Odalar", "Kayıp eşya", "Kapananlar"],
    dialogs: [dialog("Bugünü dağıt")],
  },
  {
    name: "Kat hizmetleri: Kayıp eşya",
    open: on("Kat hizmetleri", /^Kayıp eşya/),
    dialogs: [
      dialog("Yeni kayıp eşya"),
      onRow("Teslim et"),
      onRow("Elden çıkar"),
    ],
  },
  {
    name: "Personel",
    open: on("Personel", /^Çalışanlar/),
    tabs: ["Çalışanlar", "Ayrılanlar"],
    dialogs: [dialog("Yeni personel")],
  },
  { name: "Gün sonu", open: under("Hesaplar ve kasa", "Gün sonu") },
  {
    name: "Geçmiş gün sonları",
    open: under("Hesaplar ve kasa", "Geçmiş gün sonları"),
  },
  { name: "Günü kapat", open: under("Hesaplar ve kasa", "Günü kapat") },
  {
    name: "Kapanan günler",
    open: under("Hesaplar ve kasa", "Kapanan günler"),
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
    open: on("Misafirler", /^Misafirler/),
    tabs: [
      "Misafirler",
      "Firmalar",
      "Acentalar",
      "Borçlular",
      "Kara liste",
      "Tümü",
    ],
    dialogs: [dialog("Yeni misafir")],
  },
  {
    name: "Misafir",
    open: opening("Misafirler", /^Misafirler/, /Ayşe Yılmaz/),
    tabs: ["Özet", "Rezervasyonlar", "Hesap", "Belgeler"],
    dialogs: [
      more("Tahsil et"),
      more("Düzenle"),
      more("Tercihleri yaz"),
      more("Aynı kişiyi birleştir"),
    ],
  },
  {
    name: "Odalar",
    open: on("Odalar", /^Odalar/),
    tabs: ["Odalar", "Oda tipleri", "Satış dışı"],
    dialogs: [dialog("Yeni oda")],
  },
  {
    name: "Fiyatlar",
    open: on("Fiyatlar", /^Fiyatlar/),
    tabs: ["Fiyatlar", "Acenta kontratları", "Ek hizmetler", "Kurallar"],
  },
  {
    name: "Acenta kontratları",
    open: on("Fiyatlar", /^Acenta kontratları/),
    dialogs: [dialog("Yeni acenta kontratı")],
  },
  {
    name: "Acenta kontratı",
    open: opening("Fiyatlar", /^Acenta kontratları/, /Örnek kontrat/),
    tabs: [
      "Özet",
      "Fiyatlar",
      "Kontenjan",
      "Kurallar",
      "Rezervasyonlar",
      "Belgeler",
    ],
    dialogs: [more("Düzenle"), more("Sonlandır")],
  },
  {
    name: "Acenta kontratı: Kontenjan",
    open: async (page: QaPage) => {
      await opening("Fiyatlar", /^Acenta kontratları/, /Örnek kontrat/)(page);
      await tab(asPage(page), /^Kontenjan/);
    },
    dialogs: [dialog("Kontenjan yaz")],
  },
  {
    name: "Acenta",
    open: opening("Misafirler", /^Acentalar/, /Örnek/),
    tabs: ["Özet", "Rezervasyonlar", "Kontratlar", "Hesap", "Belgeler"],
  },
  { name: "Raporlar", open: { menu: "Raporlar" } },
  ...REPORTS.map((name) => ({
    name: `Rapor: ${name}`,
    open: async (page: QaPage) => {
      await menu(asPage(page), "Raporlar");
      await asPage(page)
        .getByText(name, { exact: true })
        .filter({ visible: true })
        .first()
        .click();
    },
  })),
  ...[
    "Firma",
    "Mesaj metinleri",
    "Belge seçenekleri",
    "Görünüm",
    "İçe ve dışa aktarma",
    "Yedekleme",
    "Örnek veri",
    "Lisans",
  ].map(section),
];

/** The words of the trade that the standard keeps from other programs. */
const allow = [
  ...DEFAULT_ALLOW,
  // The way to pay, with the currency the day end counts it in ("Kart" alone is the kit's own).
  "Kart (TL)",
  // The card a guest signs as they enter, and a foreigner's identity document.
  /[Kk]ayıt kartı/u,
  "Kimlik kartı",
];
/** "Hesap" is the hotel's folio (ux/accommodation.md section 4), never the name of a customer. */
const terms = DEFAULT_TERMS.filter(
  ({ pattern }) => !new RegExp(pattern).test("hesap")
);
/** A till's money that went out is signed; it is no account's debt. */
const rules = {
  balanceExempt: ["Hesaplar ve kasa", "Rapor: Tahsilat ve kasa"],
};

/** Where a button lands whose own words are not the screen's name, whatever its number is. */
const numbered = (
  labelOf: (count: number) => string,
  screen: string,
  most: number
) =>
  Object.fromEntries(
    Array.from({ length: most }, (_, count) => [labelOf(count), screen])
  );
/** Where a figure of the bar lands: on its list, whatever it reads that day. */
const FIGURES: readonly (readonly [RegExp, string])[] = [
  [/^Dolu oda [\d•−-]/u, "Konaklayanlar"],
  [/^Bugün gelecek [\d•−-]/u, "Konaklayanlar"],
  [/^Bugün çıkacak [\d•−-]/u, "Konaklayanlar"],
  [/^Alacak [\d•−-]/u, "Misafirler"],
  [/^Kasa [\d•−-]/u, "Hesaplar ve kasa"],
  [/^Banka [\d•−-]/u, "Hesaplar ve kasa"],
];
const NAMED: Readonly<Record<string, string>> = {
  // A tile of Bugün lands on the list its number counts.
  ...Object.fromEntries(
    Object.entries({
      "Gelecek oda": "Konaklayanlar",
      "Çıkacak oda": "Konaklayanlar",
      "Bekleyen kimlik bildirimi": "Konaklayanlar",
      "Bu gece boş oda": "Doluluk takvimi",
    }).flatMap(([tile, screen]) =>
      // Below zero where a type is sold twice.
      Array.from({ length: 120 }, (_, count) => [
        `${tile} ${String(count - 20)} Listeyi gör →`,
        screen,
      ])
    )
  ),
  // A booking's page is headed by who called.
  ...numbered(
    (count) => `RZ-${String(count).padStart(6, "0")}`,
    "Rezervasyonlar",
    200
  ),
  "Örnek Kanal: listeyi al": "Kanal listesi al",
  "Gün sonu yap": "Gün sonu",
};
/** A guest's booking is opened by its day. */
const DAY = /^\d{2}\.\d{2}\.\d{4}$/u;
const TARGETS = new Proxy<Record<string, string>>(NAMED, {
  get: (named, label) =>
    named[String(label)] ??
    (DAY.test(String(label)) ? "Rezervasyonlar" : undefined) ??
    FIGURES.find(([begins]) => begins.test(String(label)))?.[1],
});

test("QA gates", async () => {
  test.setTimeout(30 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    engine: ENGINE,
    allow,
    terms,
    rules,
    routes: ROUTES,
  });
  const report = await runQa(page, qa, {
    // A folder of its own, as every run: the screen list reads the reports from those.
    out: join(REPORTS_FOLDER, "gates"),
    checks: ["tour"],
  });
  await app.close();
  assertQaPassed(report);
});

// Every button of every screen, a few screens at a time: pressing them changes the data, so each
// group starts on a sample of its own. What a button does depends on neither theme nor size.
const GROUP = 5;
// Its menu screens are opened past the question, too; the tour keeps them as the menu's own, which
// is how qa knows where Back must return to.
const ALL = ROUTES.map((route) => {
  const { open } = route;
  return typeof open === "object"
    ? { ...route, open: (page: QaPage) => menu(asPage(page), open.menu) }
    : route;
});
for (const [at, { buttons, routes: group }] of pressedOf(ALL).entries()) {
  test(`QA buttons: ${group.map(({ name }) => name).join(", ")}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app, page } = await launchHost();
    await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
    const qa = defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      engine: ENGINE,
      allow,
      terms,
      rules,
      routes: group,
      buttons,
      targets: TARGETS,
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
    });
    const report = await runQa(
      page,
      { ...qa, genericVerbs: [...qa.genericVerbs, LEAVE] },
      {
        out: join(REPORTS_FOLDER, `buttons-${String(at)}`),
        checks: ["buttons"],
      }
    );
    await app.close();
    assertQaPassed(report);
  });
}

// Every field of every screen typed in, a few screens at a time.
for (let from = 0; from < ALL.length; from += GROUP) {
  const group = ALL.slice(from, from + GROUP);
  test(`QA typing: ${group.map(({ name }) => name).join(", ")}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app, page } = await launchHost();
    await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
    const qa = defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      engine: ENGINE,
      allow,
      terms,
      rules,
      routes: group,
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
    });
    const report = await runQa(page, qa, {
      out: join(REPORTS_FOLDER, `typing-${from / GROUP}`),
      checks: ["typing"],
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
    engine: ENGINE,
    allow,
    terms,
    rules,
    routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
    viewports: [{ width: 1280, height: 800 }],
    themes: ["light"],
    // Every tour Yardım lists, run to its end: a step whose target is not found is a finding.
    tours: {
      open: (each) =>
        asPage(each)
          .getByText("Yardım", { exact: true })
          .filter({ visible: true })
          .first()
          .click(),
    },
  });
  const report = await runQa(page, qa, {
    out: join(REPORTS_FOLDER, "tours"),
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
    allow,
    terms,
    rules,
    routes: [
      { name: "Bugün", open: { menu: "Bugün" } },
      ...["Firma", "Yedekleme", "Lisans"].map(section),
    ],
  });
  const report = await runQa(page, qa, {
    out: join(REPORTS_FOLDER, "read-only"),
    // Its buttons are the shell test's: which are greyed, which stay open.
    checks: ["tour"],
  });
  await app.close();
  assertQaPassed(report);
});

// Last: what passed above, for the programs of this engine to leave out of their own runs.
test("QA screen list", () => {
  keepScreenList({
    reports: REPORTS_FOLDER,
    engine: ENGINE,
    program: PROGRAM,
    file: join(ROOT, "qa-screens.json"),
  });
});
