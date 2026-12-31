import { tourTargets } from "@handijitcom/app-kit/react";
import type { GuidedTour } from "@handijitcom/app-kit/react";
import { omit } from "@handijitcom/engine-accommodation";
import type {
  AccommodationProgramDefinition,
  MenuItemId,
} from "@handijitcom/engine-accommodation";

import type { Route } from "./routes";

const { listRow, menu, nextStep, recordHeader, tab } = tourTargets;

/** What the general tour says of each item of the sidebar. */
const ITEMS: Readonly<
  Record<MenuItemId, { readonly route: Route; readonly text: string }>
> = {
  today: {
    route: { view: "today" },
    text: "Bugün gelecekler, çıkacaklar ve bekleyen işler burada. Bir kutuya tıklayınca listesi açılır.",
  },
  calendar: {
    route: { view: "calendar" },
    text: "Hangi oda hangi gece kimde, bir bakışta görünür. Boş bir güne tıklayınca o odayla yeni rezervasyon başlar.",
  },
  bookings: {
    route: { view: "bookings" },
    text: "Opsiyondan çıkışa her rezervasyon buradadır. Sayfasının sağ üstündeki düğme sıradaki adımı gösterir.",
  },
  occupants: {
    route: { view: "occupants" },
    text: "Gelecekler, içeridekiler ve çıkacaklar. Kimlik bildirimi bekleyenler de kendi sekmesindedir.",
  },
  accounts: {
    route: { view: "accounts" },
    text: "Misafirin, firmanın ve acentanın borcu, faturalar, kasa ve gün sonu tek yerdedir.",
  },
  housekeeping: {
    route: { view: "housekeeping" },
    text: "Hangi oda kirli, hangisi hazır, burada durur. Sabah günün odalarını görevlilere dağıtırsınız.",
  },
  guests: {
    route: { view: "guests" },
    text: "Misafirin tercihleri, eski rezervasyonları ve hesabı kendi sayfasındadır.",
  },
  rooms: {
    route: { view: "rooms" },
    text: "Odalarınızı yazın; arızalı odayı tarihiyle satış dışı bırakın.",
  },
  prices: {
    route: { view: "prices" },
    text: "Oda fiyatlarını sezona ve pansiyon tipine göre yazın; yürürlüğe koyunca rezervasyonda kendiliğinden gelir.",
  },
  staff: {
    route: { view: "staff" },
    text: "Kat ve resepsiyon görevlilerinizi yazın; günün temizliği kat görevlilerine dağıtılır.",
  },
  reports: {
    route: { view: "reports" },
    text: "Doluluğu, gelecek rezervasyonları ve iptalleri buradan görür, yazdırır ya da Excel’e aktarırsınız.",
  },
};

/** The tours of the main tasks (ux G1, G2, G3, G5, G6, G8, G9). */
const TASKS: readonly (GuidedTour<Route> & {
  readonly needs: readonly MenuItemId[];
})[] = [
  {
    id: "booking",
    needs: ["calendar", "bookings"],
    title: "Rezervasyon alın",
    summary: "Boş odaya bakın, fiyatı söyleyin, rezervasyonu yazın.",
    steps: [
      {
        id: "calendar",
        target: menu("Doluluk takvimi"),
        title: "Müsaitlik sor",
        content:
          "Takvimin üstündeki “Müsaitlik sor” (F2) tarih ve kişi sayısına göre boş odaları ve fiyatlarını söyler.",
        route: { view: "calendar" },
      },
      {
        id: "list",
        target: tab("Kesin"),
        title: "Rezervasyonlar",
        content:
          "Kaydettiğiniz rezervasyon burada durur; opsiyonlu olanlar Opsiyon sekmesinde bekler.",
        route: { view: "bookings" },
      },
    ],
  },
  {
    id: "check-in",
    needs: ["bookings", "occupants"],
    title: "Giriş yapın",
    summary: "Gelen misafirin odasını verin, kimliğini yazın.",
    steps: [
      {
        id: "arriving",
        target: tab("Gelecekler"),
        title: "Gelecekler",
        content:
          "Bugün gelecek odalar bu sekmededir. Satırdaki “Giriş yap” odayı ve konaklayanları sorar.",
        route: { view: "occupants", tab: "arriving" },
      },
      {
        id: "booking",
        target: recordHeader,
        title: "Rezervasyon",
        content:
          "Satıra tıklayınca rezervasyonun sayfası açılır: odaları, geceleri ve konaklayanları oradadır.",
        route: { view: "bookings", tab: "all" },
        open: listRow,
      },
      {
        id: "step",
        target: nextStep,
        title: "Sıradaki adım",
        content:
          "Bu düğme rezervasyonun durumuna göre değişir: Kesinleştir, Giriş yap, Çıkış yap.",
        // Named, for the page comes back on "Tümü" of the step before: one given up has no button.
        route: { view: "bookings", tab: "confirmed" },
        open: listRow,
      },
    ],
  },
  {
    id: "account",
    needs: ["bookings", "accounts"],
    title: "Kaporayı ve ödemeyi alın",
    summary: "Kapora alın, ek hizmet yazın, kalanı tahsil edin.",
    steps: [
      {
        id: "list",
        target: tab("Açık hesaplar"),
        title: "Açık hesaplar",
        content:
          "İçerideki ve kaporası alınan misafirlerin hesabı buradadır. Geceler geçtikçe oda ücreti kendiliğinden yazılır.",
        route: { view: "accounts", tab: "open" },
      },
      {
        id: "account",
        target: nextStep,
        title: "Hesabın sıradaki adımı",
        content:
          "Satıra tıklayınca hesabın sayfası açılır. Bu düğme duruma göre Tahsil et, İade et ya da Kapat ve fatura olur; ek hizmeti yanındaki “Hesaba ekle” ile yazarsınız.",
        route: { view: "accounts", tab: "open" },
        open: listRow,
      },
    ],
  },
  {
    id: "check-out",
    needs: ["occupants", "accounts"],
    title: "Çıkış yapın",
    summary: "Kalanı alın, odayı boşaltın, faturayı hazırlayın.",
    steps: [
      {
        id: "leaving",
        target: tab("Çıkacaklar"),
        title: "Çıkacaklar",
        content:
          "Satırdaki “Çıkış yap” kalan tutarı gösterir; ödeme türünü seçip tek düğmeyle tahsil eder, çıkışı yazarsınız.",
        route: { view: "occupants", tab: "leaving" },
      },
      {
        id: "invoices",
        target: tab("Faturalar"),
        title: "Fatura",
        content:
          "Çıkışta hazırlanan fatura taslağı burada bekler; kontrol edip “Faturayı kes”e basın.",
        route: { view: "accounts", tab: "invoices" },
      },
    ],
  },
  {
    id: "housekeeping",
    needs: ["housekeeping"],
    title: "Odaları temizletin",
    summary: "Kirli odaları dağıtın, biteni işaretleyin.",
    steps: [
      {
        id: "board",
        target: tab("Odalar"),
        title: "Odaların durumu",
        content:
          "Çıkışı yapılan oda kendiliğinden Kirli olur. Sağ üstteki “Bugünü dağıt” odaları seçtiğiniz görevlilere eşit böler; biten odaya tıklayıp Temiz olarak kaydedersiniz.",
        route: { view: "housekeeping" },
      },
      {
        id: "lost",
        target: tab("Kayıp eşya"),
        title: "Kayıp eşya",
        content:
          "Odada unutulanı buraya yazın. Sahibi gelince “Teslim et” kaydı kapatır ve tutanağını yazdırır.",
        route: { view: "housekeeping", tab: "lost" },
      },
    ],
  },
  {
    id: "day-end",
    needs: ["accounts"],
    title: "Kasayı kapatın",
    summary: "Kasayı sayın, farkı yazın.",
    steps: [
      {
        id: "till",
        target: tab("Kasa"),
        title: "Kasa",
        content:
          "Gün içinde alınan ve verilen para burada durur. Akşam sağ üstteki “Gün sonu” ile kasayı bir kez sayarsınız. Otelde biten gün, gece yarısından sonra Bugün sayfasındaki “Günü kapat” ile kapatılır.",
        route: { view: "accounts", tab: "till" },
      },
    ],
  },
  {
    id: "notices",
    needs: ["occupants"],
    title: "Kimlik bildirimini işaretleyin",
    summary: "Bildirilecekleri görün, girdiğinizi işaretleyin.",
    steps: [
      {
        id: "notices",
        target: tab("Kimlik bildirimi"),
        title: "Bildirilecekler",
        content:
          "Program kolluğa bilgi göndermez. Listedekileri kendi bildirim ekranınızda girin, sonra seçip “Elle bildirildi”ye basın.",
        route: { view: "occupants", tab: "notices" },
      },
    ],
  },
];

/**
 * The program's guided tours (TASARIM section 11): the general one over its own sidebar, which the
 * first start offers, then one for each main task the program has the pages of.
 */
const toursOf = (
  { menu: items }: Pick<AccommodationProgramDefinition, "menu">,
  labels: Readonly<Record<string, string>>
): readonly GuidedTour<Route>[] => [
  {
    id: "general",
    title: "Programı tanıyın",
    summary: "Bölümler ve günlük işin sırası.",
    steps: [
      ...items.map((id) => ({
        id,
        target: menu(labels[id] ?? ""),
        title: labels[id] ?? "",
        content: ITEMS[id].text,
        route: ITEMS[id].route,
      })),
      {
        id: "settings",
        target: menu("Ayarlar"),
        title: "Ayarlar",
        content:
          "Firma bilgileriniz, yedekleme ve Excel’den içe aktarma buradadır.",
        placement: "right",
        route: { view: "settings" } as const,
      },
      {
        id: "help",
        target: menu("Yardım"),
        title: "Yardım",
        content:
          "Takıldığınızda buraya ya da F1’e basın. Açık sayfanın konusu önce gelir; bu turlar da oradadır.",
        placement: "right",
        route: { view: "today" } as const,
      },
    ],
  },
  ...TASKS.filter(({ needs }) => needs.every((id) => items.includes(id))).map(
    (tour) => omit(tour, "needs")
  ),
];

export { toursOf };
