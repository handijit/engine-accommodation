import { formatDay } from "@handijitcom/app-kit";
import {
  loadTiles,
  useEngine,
  useLoad,
  useSeen,
} from "@handijitcom/app-kit/program-react";
import {
  HomePage,
  StartChecklist,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { HomeTile } from "@handijitcom/app-kit/react";
import { COMPANY_CHANNELS } from "@handijitcom/engine-kit";
import { formatNumber } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { moneyText } from "../kit";
import type { Page } from "../kit";
import { finishReminder } from "../parts/reminders";
import type { Route } from "../routes";

/** `dashboard.today`. */
type Today = {
  readonly day: string;
  readonly figures: Readonly<
    Record<
      "arrivals" | "departures" | "freeTonight" | "inHouse" | "notices",
      number
    >
  >;
  readonly items: readonly {
    readonly group: string;
    readonly id: string;
    readonly record: string;
    readonly title: string;
    readonly text: string;
    readonly tone: "danger" | "warning";
    readonly version?: number;
    readonly amount?: number;
  }[];
  /** How many wait in all: `items` may hold fewer. */
  readonly waiting: number;
};

const BADGES = {
  danger: { label: "Gecikti", tone: "danger" },
  warning: { label: "Bekliyor", tone: "warning" },
} as const;

/** Bugün: who comes, who leaves, what the police are told, and what waits. */
const TodayPage = (): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const checklistSeen = useSeen("checklist");
  const load = useLoad(
    () =>
      loadTiles({
        today: () => call<Today>("dashboard.today"),
        rooms: () => call<Page<unknown>>("rooms.room:list", { limit: 1 }),
        prices: () => call<{ current: unknown }>("pricing.tariff.read"),
        company: () =>
          call<{ address: string | null; phone: string | null }>(
            COMPANY_CHANNELS.get
          ),
      }),
    []
  );
  const data = load.data;
  const items = data?.today?.items ?? [];
  const waiting = data?.today?.waiting ?? 0;
  const tile = (
    id: keyof Today["figures"],
    label: string,
    tone: NonNullable<HomeTile["tone"]>,
    route: Route
  ): HomeTile => ({
    id,
    label,
    tone,
    count: data?.today?.figures[id] ?? 0,
    onOpen: () => navigation.navigate(route),
  });
  const checklist = [
    {
      id: "company",
      label: "Firma bilgilerinizi girin",
      hint: "Mesajlarda ve çıktılarda adınız, adresiniz ve telefonunuz yazar.",
      isDone: data?.company?.address != null || data?.company?.phone != null,
      onSelect: () =>
        navigation.navigate({ view: "settings", section: "company" }),
    },
    {
      id: "rooms",
      label: "Odalarınızı ekleyin",
      hint: "Tek tek ya da Excel listesinden.",
      isDone: (data?.rooms?.total ?? 0) > 0,
      onSelect: () => navigation.navigate({ view: "rooms" }),
    },
    {
      id: "prices",
      label: "Fiyatlarınızı yazın",
      hint: "Fiyat listesi yürürlüğe girince rezervasyonun tutarı kendiliğinden gelir.",
      isDone: data?.prices?.current != null,
      onSelect: () => navigation.navigate({ view: "prices" }),
    },
  ];
  const isStarting =
    data !== null &&
    checklistSeen.isSeen === false &&
    checklist.some((item) => !item.isDone);
  return (
    <HomePage
      {...(data?.today == null ? {} : { subtitle: formatDay(data.today.day) })}
      primaryAction={{
        label: "Yeni rezervasyon",
        onClick: () => navigation.navigate({ view: "booking-new" }),
      }}
      tiles={[
        tile("arrivals", "Gelecek oda", "warning", {
          view: "occupants",
          tab: "arriving",
        }),
        tile("departures", "Çıkacak oda", "info", {
          view: "occupants",
          tab: "leaving",
        }),
        tile("notices", "Bekleyen kimlik bildirimi", "danger", {
          view: "occupants",
          tab: "notices",
        }),
        tile("freeTonight", "Bu gece boş oda", "success", {
          view: "calendar",
        }),
      ]}
      nextUp={items.map((item) => ({
        id: item.id,
        title: item.title,
        meta: item.text,
        ...(item.amount === undefined
          ? {}
          : { amount: moneyText(item.amount) as string }),
        status: BADGES[item.tone],
        onOpen: () =>
          navigation.navigate(
            item.group === "close-day"
              ? { view: "close-day" }
              : item.group === "not-ready"
                ? { view: "housekeeping" }
                : ["owing", "overdue", "refund"].includes(item.group)
                  ? { view: "account", id: item.record }
                  : item.group === "guest-reminder"
                    ? { view: "guest", id: item.record }
                    : {
                        view: "booking",
                        id: item.record,
                        ...(item.group === "unassigned" ||
                        item.group === "overbooked"
                          ? { tab: "rooms" }
                          : {}),
                      }
          ),
        ...(item.version === undefined
          ? {}
          : {
              action: {
                label: "Yapıldı",
                isWrite: true,
                onClick: () =>
                  finishReminder(
                    call,
                    { id: item.id, version: item.version as number },
                    load.reload
                  ),
              },
            }),
      }))}
      nextUpTitle={
        // The list says how many lines it holds; what was not read is said here.
        waiting > items.length
          ? `Bekleyenler: ${formatNumber(waiting)} işten ilk ${formatNumber(items.length)} satır`
          : "Bekleyenler"
      }
      emptyNextUp={{
        text: "Bekleyen iş yok.",
        tip: "Opsiyonu dolan, gelmeyen, çıkış günü geçen, odası atanmamış ya da hazır olmayan, ödemesi kalan misafir ve günü gelen hatırlatmalar burada görünür.",
      }}
      {...(isStarting
        ? {
            checklist: (
              <StartChecklist
                items={checklist}
                onDismiss={() => void checklistSeen.markSeen()}
              />
            ),
          }
        : {})}
      isLoading={load.isLoading && data === null}
      error={load.error}
      onRetry={load.reload}
      testId="today"
    />
  );
};

export { TodayPage };
