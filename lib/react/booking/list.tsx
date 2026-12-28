import { todayIso } from "@handijitcom/app-kit";
import { RulesPanel, useNavigation } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import type { ReactElement } from "react";
import { useState } from "react";

import { ChannelDialog, ChannelRemoval, channelsTab } from "../channels/list";
import type { Channel } from "../channels/list";
import { useOptionSettings, useTimeSettings } from "../pages/settings-sections";
import { listTab, TabbedList } from "../parts/list";
import type { BookingsTab, Route } from "../routes";
import { bookingColumns, isBookingClosed } from "./columns";
import { useBookingCells } from "./discount";
import type { Booking } from "./types";

type List = {
  readonly id: Exclude<BookingsTab, "channels" | "rules">;
  readonly label: string;
  readonly filters: Readonly<Record<string, unknown>>;
  readonly empty: { readonly title: string; readonly description: string };
};
const listsOf = (today: string): readonly List[] => [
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
    id: "option",
    label: "Opsiyon",
    filters: { state: ["option", "expired"] },
    empty: {
      title: "Opsiyonlu rezervasyon yok.",
      description: "Kesinleşmesi beklenenler burada, bitiş zamanlarıyla durur.",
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
  const { has, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const add = {
    label: `Yeni ${lower("booking")}`,
    onClick: () => navigation.navigate({ view: "booking-new" }),
  };
  const hasChannels = has("channels");
  const [dialog, setDialog] = useState<{
    readonly kind: "edit" | "remove";
    readonly row: Channel | null;
  } | null>(null);
  const [round, setRound] = useState(0);
  const addChannel = {
    label: `Yeni ${lower("channel")}`,
    onClick: () => setDialog({ kind: "edit", row: null }),
  };
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  return (
    <>
      <TabbedList
        title={term("booking.plural")}
        tab={tab}
        onTab={(id) =>
          navigation.replace({ view: "bookings", tab: id as BookingsTab })
        }
        round={round}
        primaryAction={tab === "channels" ? addChannel : add}
        moreActions={
          hasChannels
            ? [
                {
                  id: "channel-import",
                  label: "Kanal listesi al",
                  isWrite: true,
                  onSelect: () =>
                    navigation.navigate({ view: "channel-import" }),
                },
                {
                  id: "channel-close",
                  label: "Kanallarda kapatılacak geceler",
                  onSelect: () =>
                    navigation.navigate({ view: "channel-close" }),
                },
              ]
            : []
        }
        tabs={[
          ...listsOf(todayIso()).map(({ id, label, filters, empty }) =>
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
              isClosed: isBookingClosed,
              useCells: useBookingCells,
              onOpen: (row) =>
                navigation.navigate({ view: "booking", id: row.id }),
              empty: id === "cancelled" ? empty : { ...empty, action: add },
            })
          ),
          ...(hasChannels
            ? [
                channelsTab({
                  add: addChannel,
                  onImport: ({ id }) =>
                    navigation.navigate({
                      view: "channel-import",
                      channel: id,
                    }),
                  onOpen: (row) => setDialog({ kind: "edit", row }),
                  onRemove: (row) => setDialog({ kind: "remove", row }),
                }),
              ]
            : []),
        ]}
        panels={[{ id: "rules", label: "Kurallar", content: <BookingRules /> }]}
        testId="bookings"
      />
      {dialog?.kind === "edit" && (
        <ChannelDialog row={dialog.row} onClose={close} onSaved={changed} />
      )}
      {dialog?.kind === "remove" && dialog.row !== null && (
        <ChannelRemoval row={dialog.row} onClose={close} onRemoved={changed} />
      )}
    </>
  );
};

export { BookingsPage };
