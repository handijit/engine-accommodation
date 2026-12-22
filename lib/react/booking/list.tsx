import { todayIso } from "@handijitcom/app-kit";
import { RulesPanel, useNavigation } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import type { ReactElement } from "react";

import { useOptionSettings, useTimeSettings } from "../pages/settings-sections";
import { listTab, TabbedList } from "../parts/list";
import type { BookingsTab, Route } from "../routes";
import { bookingColumns } from "./columns";
import type { Booking } from "./types";

type List = {
  readonly id: Exclude<BookingsTab, "rules">;
  readonly label: string;
  readonly filters: Readonly<Record<string, unknown>>;
  readonly empty: { readonly title: string; readonly description: string };
};
const listsOf = (today: string): readonly List[] => [
  {
    id: "option",
    label: "Opsiyon",
    filters: { state: ["option", "expired"] },
    empty: {
      title: "Opsiyonlu rezervasyon yok.",
      description: "Kesinleşmesi beklenenler burada, bitiş zamanlarıyla durur.",
    },
  },
  {
    id: "confirmed",
    label: "Kesin",
    filters: { state: ["confirmed"] },
    empty: {
      title: "Kesin rezervasyon yok.",
      description: "Gelecek misafirler, giriş günü yakın olan önde.",
    },
  },
  {
    id: "today",
    label: "Bugün gelecek",
    filters: {
      state: ["confirmed", "option", "expired"],
      arrival: { from: today, to: today },
    },
    empty: {
      title: "Bugün gelecek rezervasyon yok.",
      description: "Giriş günü bugün olanlar burada listelenir.",
    },
  },
  {
    id: "cancelled",
    label: "İptal ve gelmedi",
    filters: { state: ["cancelled", "no_show"] },
    empty: {
      title: "İptal edilen ya da gelmeyen yok.",
      description: "Kapanan rezervasyonlar nedeniyle birlikte burada durur.",
    },
  },
  {
    id: "all",
    label: "Tümü",
    filters: {},
    empty: {
      title: "Henüz rezervasyon yok.",
      description:
        "Tek tek yazın ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
    },
  },
];

const BookingRules = (): ReactElement => (
  <RulesPanel
    sections={[
      { id: "option", label: "Opsiyon", ...useOptionSettings() },
      { id: "times", label: "Giriş ve çıkış saati", ...useTimeSettings() },
    ]}
  />
);

/** Rezervasyonlar: from the option to the end, by what each waits for. */
const BookingsPage = ({
  tab = "confirmed",
}: {
  readonly tab?: BookingsTab;
}): ReactElement => {
  const { lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const add = {
    label: `Yeni ${lower("booking")}`,
    onClick: () => navigation.navigate({ view: "booking-new" }),
  };
  return (
    <TabbedList
      title={term("booking.plural")}
      tab={tab}
      onTab={(id) =>
        navigation.replace({ view: "bookings", tab: id as BookingsTab })
      }
      primaryAction={add}
      tabs={listsOf(todayIso()).map(({ id, label, filters, empty }) =>
        listTab<Booking>({
          id,
          label,
          channel: "bookings.booking",
          filters,
          ...(id === "cancelled" || id === "all"
            ? { sort: { field: "arrival_on", direction: "desc" } }
            : {}),
          noun: lower("booking"),
          placeholder: "Ad, telefon, rezervasyon no, voucher ya da oda",
          columns: bookingColumns({
            hasOption: id === "option",
            hasReason: id === "cancelled",
          }),
          onOpen: (row) => navigation.navigate({ view: "booking", id: row.id }),
          empty: id === "cancelled" ? empty : { ...empty, action: add },
        })
      )}
      panels={[{ id: "rules", label: "Kurallar", content: <BookingRules /> }]}
      testId="bookings"
    />
  );
};

export { BookingsPage };
