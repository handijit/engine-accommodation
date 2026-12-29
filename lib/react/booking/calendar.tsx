import { todayIso } from "@handijitcom/app-kit";
import {
  CalendarBoard,
  Page,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { BLOCK_KINDS } from "@handijitcom/engine-accommodation";
import { Button, ChipGroup, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { act, labelIn, plusDays } from "../kit";
import type { BookingStart, Route } from "../routes";
import { AskDialog } from "./ask";
import { useHouse } from "./house";
import { ChangeRoomDialog } from "./room-dialogs";
import type { RoomDraft } from "./room-form";
import type { BookingDetail, BookingRoom } from "./types";

type View = "month" | "twoWeeks";
/** `rooms.calendar`. */
type Plan = {
  readonly rooms: readonly {
    readonly id: string;
    readonly title: string;
    readonly typeId: string;
    readonly typeName: string;
  }[];
  readonly items: readonly {
    readonly id: string;
    readonly type: "block" | "booking";
    readonly record: string;
    readonly room: string | null;
    readonly roomType: string;
    readonly arrivalOn: string;
    readonly departureOn: string;
    readonly state: string;
    readonly code: string;
    readonly name: string;
    readonly isOverbooked: boolean;
  }[];
  readonly free: readonly { readonly on: string; readonly free: number }[];
};
type Item = Plan["items"][number];

/** The first day on screen and how many: a week back, or the whole month with its edges. */
const spanOf = (view: View, date: string): { from: string; days: number } =>
  view === "month"
    ? { from: plusDays(`${date.slice(0, 8)}01`, -7), days: 45 }
    : { from: plusDays(date, -7), days: 28 };

const toneOf = ({
  isOverbooked,
  state,
}: Item): "danger" | "info" | "success" | "warning" =>
  isOverbooked || state === "expired"
    ? "danger"
    : state === "option"
      ? "warning"
      : state === "in_house" || state === "checked_out"
        ? "success"
        : "info";
/** Only what has not begun is moved here; a guest in the house has "Oda değiştir". */
const isMoved = ({ state }: Item): boolean =>
  ["confirmed", "expired", "option"].includes(state);

const WAITING = "type:";
/** The row of a type's bookings whose room is not given yet. */
const waitingRow = (type: string): string => `${WAITING}${type}`;

/** Doluluk takvimi: every room in a row, who sleeps there on which night and when it is free. */
const CalendarPage = ({
  isAsking: isAsked = false,
}: {
  readonly isAsking?: boolean;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const today = todayIso();
  const [date, setDate] = useTabState("date", today);
  const [view, setView] = useTabState<View>("view", "twoWeeks");
  const [roomType, setType] = useTabState<string | null>("type", null);
  const [isAsking, setAsking] = useState(false);
  const [moved, setMoved] = useState<{
    readonly of: BookingDetail;
    readonly room: BookingRoom;
    readonly patch: Partial<RoomDraft>;
  } | null>(null);
  const stopAsking = (): void => {
    setAsking(false);
    // Coming back to the tab later does not ask again, and F2 does.
    if (isAsked) navigation.replace({ view: "calendar" });
  };
  const house = useHouse();
  const span = spanOf(view, date);
  const types = useLoad(
    () =>
      call<Plan>("rooms.calendar", { from: today, days: 1 }).then((plan) => ({
        rows: [
          ...new Map(
            plan.rooms.map(({ typeId, typeName }) => [typeId, typeName])
          ),
        ].map(([value, label]) => ({ value, label })),
        free: plan.free[0]?.free ?? 0,
      })),
    []
  );
  const load = useLoad(
    () => call<Plan>("rooms.calendar", { ...span, roomType }),
    [span.from, span.days, roomType]
  );
  const rooms = load.data?.rooms ?? [];
  const items = load.data?.items ?? [];
  // A house sold by its rooms' names has a type behind each room: nothing to group by.
  const isGrouped = house?.isByRoom !== true;
  const waiting = new Set(
    items.flatMap(({ room, roomType: type }) => (room === null ? [type] : []))
  );
  const order = [
    ...new Set([...rooms.map(({ typeId }) => typeId), ...waiting]),
  ];
  const book = (start?: BookingStart): void =>
    navigation.navigate({
      view: "booking-new",
      ...(start === undefined ? {} : { start }),
    });
  /** A bar dropped elsewhere opens the change with its new price; nothing is written by the drop. */
  const move = async (
    id: string,
    start: string,
    end: string,
    row: string | undefined
  ): Promise<void> => {
    const item = items.find((each) => each.id === id);
    if (item === undefined) return;
    const of = await call<BookingDetail>("bookings.detail", {
      booking: item.record,
    });
    const own = of.rooms.find((each) => each.id === id);
    if (own === undefined) return;
    const room = rooms.find((each) => each.id === row);
    setMoved({
      of,
      room: own,
      patch: {
        arrivalOn: start.slice(0, 10),
        departureOn: end.slice(0, 10),
        ...(room !== undefined
          ? {
              room: room.id,
              givenType: room.typeId,
              ...(isGrouped ? {} : { roomType: room.typeId }),
            }
          : row?.startsWith(WAITING) === true
            ? { room: null, givenType: item.roomType }
            : {}),
      },
    });
  };
  return (
    <>
      <Page
        title="Doluluk takvimi"
        {...(types.data === null
          ? {}
          : {
              subtitle:
                types.data.free < 0
                  ? `Bu gece ${String(-types.data.free)} oda fazla satıldı`
                  : `Bu gece ${String(types.data.free)} oda boş`,
            })}
        layout="fill"
        actions={
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => setAsking(true)}
          >
            Müsaitlik sor
          </Button>
        }
        toolbar={
          isGrouped && (types.data?.rows.length ?? 0) > 1 ? (
            <ChipGroup<string>
              label="Oda tipi"
              options={[
                { value: "", label: "Tüm tipler" },
                ...(types.data?.rows ?? []),
              ]}
              value={roomType ?? ""}
              onChange={(picked) => setType(picked || null)}
            />
          ) : undefined
        }
        testId="calendar"
      >
        <CalendarBoard
          layout="timeline"
          label="Doluluk takvimi"
          view={view}
          onViewChange={setView}
          date={date}
          onDateChange={setDate}
          today={today}
          resources={order.flatMap((type) => {
            const own = rooms.filter(({ typeId }) => typeId === type);
            const group = own[0]?.typeName ?? "Odası olmayan tip";
            return [
              ...(waiting.has(type)
                ? [
                    {
                      id: waitingRow(type),
                      label: "Odasız",
                      detail: isGrouped ? "Oda bekleyen" : group,
                      ...(isGrouped ? { group } : {}),
                    },
                  ]
                : []),
              ...own.map(({ id, title }) => ({
                id,
                label: title,
                ...(isGrouped ? { group } : {}),
              })),
            ];
          })}
          events={items.map((item) => ({
            id: item.id,
            title:
              item.type === "block"
                ? `${labelIn(BLOCK_KINDS, item.state) ?? ""}: ${item.name}`
                : item.name,
            start: `${item.arrivalOn}T00:00`,
            end: `${item.departureOn}T00:00`,
            resourceId: item.room ?? waitingRow(item.roomType),
            tone: item.type === "block" ? ("neutral" as const) : toneOf(item),
            isLocked: !isMoved(item),
            isBackground: item.type === "block",
          }))}
          onEventOpen={(id) => {
            const item = items.find((each) => each.id === id);
            if (item?.type === "booking")
              navigation.navigate({ view: "booking", id: item.record });
          }}
          onEventChange={({ id, start, end, resourceId }) =>
            void act(() => move(id, start, end, resourceId))
          }
          onSlotSelect={({ start, resourceId }) => {
            const room = rooms.find(({ id }) => id === resourceId);
            const day = start.slice(0, 10);
            if (day < today) return;
            book({
              arrivalOn: day,
              departureOn: plusDays(day, 1),
              ...(room === undefined
                ? resourceId?.startsWith(WAITING) === true
                  ? { roomType: resourceId.slice(WAITING.length) }
                  : {}
                : { room: room.id, roomType: room.typeId }),
            });
          }}
          newAction={{ label: "Yeni rezervasyon", onSelect: () => book() }}
          // A type's waiting row holds several bookings at once: they do not clash.
          showConflicts={false}
          isLoading={load.data === null && load.error === null}
          error={load.error}
          onRetry={load.reload}
        />
      </Page>
      {(isAsking || isAsked) && (
        <AskDialog
          onClose={stopAsking}
          onBook={(start) => {
            stopAsking();
            book(start);
          }}
        />
      )}
      {moved !== null && (
        <ChangeRoomDialog
          {...moved}
          onClose={() => setMoved(null)}
          onSaved={() => {
            setMoved(null);
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { CalendarPage };
