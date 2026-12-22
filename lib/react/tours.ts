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
  reports: {
    route: { view: "reports" },
    text: "Doluluğu, gelecek rezervasyonları ve iptalleri buradan görür, yazdırır ya da Excel’e aktarırsınız.",
  },
};

/** The tours of the main tasks (ux G1, G3, G6). */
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
        route: { view: "bookings" },
        open: listRow,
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
    steps: items.map((id) => ({
      id,
      target: menu(labels[id] ?? ""),
      title: labels[id] ?? "",
      content: ITEMS[id].text,
      route: ITEMS[id].route,
    })),
  },
  ...TASKS.filter(({ needs }) => needs.every((id) => items.includes(id))).map(
    (tour) => omit(tour, "needs")
  ),
];

export { toursOf };
