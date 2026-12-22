import { formatDay, todayIso } from "@handijitcom/app-kit";
import { COMPANY_CHANNELS } from "@handijitcom/engine-kit";
import {
  ContentCard,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { RecordAction } from "@handijitcom/app-kit/react";
import {
  PhoneWithMessage,
  ProgramRecordDialog,
  ReasonDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ACCOMMODATION_RECORD_TYPES,
  BOOKING_ROOM_STATE_TONES,
  BOOKING_ROOM_STATES,
  BOOKING_STATE_TONES,
  BOOKING_STATES,
  CHANNELS,
  FORM_FIELDS,
  SEGMENTS,
} from "@handijitcom/engine-accommodation";
import {
  Alert,
  Button,
  DataTable,
  FormGrid,
  Select,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import { Message } from "../dialogs/message";
import type { MessageTo } from "../dialogs/message";
import {
  act,
  dayText,
  Fact,
  labelIn,
  moneyText,
  useLanding,
  useOpen,
  wallText,
} from "../kit";
import { useContracts } from "../pages/contracts";
import { filesTab } from "../parts/files";
import { RemindersCard } from "../parts/reminders";
import type { Route } from "../routes";
import {
  AddRoomDialog,
  AssignDialog,
  ChangeRoomDialog,
  MoveDialog,
} from "./room-dialogs";
import { AddSleeperDialog } from "../stay/add-sleeper";
import { CheckOutDialog } from "../stay/check-out";
import { BookingAccounts } from "./accounts";
import { EndDialog } from "./end";
import { useHouse } from "./house";
import { partyText } from "./stay";
import type { Booking, BookingDetail, BookingRoom } from "./types";

/** What is written to a guest about a booking. */
const bookingMessage = (
  row: Booking,
  rooms: readonly BookingRoom[],
  /** With the lodging tax what the guest will pay, and what is paid of it. */
  { total, paid }: { readonly total: number; readonly paid: number },
  address: string | null,
  /** The agency pays the rooms: their price is not the guest's to read. */
  isAgencyPaid: boolean
): MessageTo => {
  const reservation = {
    kind: "reservation",
    values: {
      giriş: formatDay(row.arrival_on),
      çıkış: formatDay(row.departure_on),
      oda: rooms.map(({ type_name: type }) => type).join(", "),
      tutar: moneyText(total),
      kapora: moneyText(paid),
    },
  };
  const directions = {
    kind: "directions",
    values: { giriş: formatDay(row.arrival_on), adres: address },
  };
  // The ready text says the price; the guest of an agency gets none of the house's.
  const told = isAgencyPaid ? [] : [reservation];
  const thanks = { kind: "thanks", values: {} };
  return {
    name: row.contact_name,
    phone: row.phone,
    asks:
      row.state === "checked_out"
        ? [thanks]
        : row.state === "in_house"
          ? [thanks, ...told]
          : [...told, directions],
  };
};

type RoomAct =
  "assign" | "back" | "change" | "checkOut" | "drop" | "move" | "sleeper";
type Dialog =
  | {
      readonly kind:
        "add" | "cancel" | "edit" | "message" | "noShow" | "remove";
    }
  | { readonly kind: "leave"; readonly rooms: readonly BookingRoom[] }
  | { readonly kind: RoomAct; readonly room: BookingRoom };

const OPEN = ["option", "expired", "confirmed", "in_house"];

/** Rezervasyon: from the first call to the last key, its rooms and who sleeps in them. */
const BookingPage = ({
  id,
  tab = "summary",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, has, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const landing = useLanding();
  const open = useOpen();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [round, setRound] = useState(0);
  const load = useLoad(
    () => call<BookingDetail>("bookings.detail", { booking: id }),
    [id, round]
  );
  const company = useLoad(
    () => call<{ address: string | null }>(COMPANY_CHANNELS.get),
    []
  );
  const row = load.data?.booking ?? null;
  const rooms = load.data?.rooms ?? [];
  const tax = load.data?.lodgingTax ?? 0;
  const today = todayIso();
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const isOpen = row !== null && OPEN.includes(row.state);
  const isBefore = isOpen && row.state !== "in_house";
  const comes = rooms.filter(({ state }) => state === "active");
  const inHouse = rooms.filter(({ state }) => state === "in_house");
  const enter = (room: BookingRoom): void =>
    navigation.navigate({ view: "check-in", id: room.id });
  const confirm = (): void =>
    void act(async () => {
      await call("bookings.confirm", { booking: id });
      toast.success("Rezervasyon kesinleşti.");
      changed();
    });
  const ask =
    (kind: "add" | "cancel" | "edit" | "message" | "noShow" | "remove") =>
    (): void =>
      setDialog({ kind });
  const write = (
    kind: Parameters<typeof ask>[0],
    label: string
  ): RecordAction => ({
    id: kind,
    label,
    isWrite: true,
    onSelect: ask(kind),
  });

  /** The one thing that comes next, by where the booking stands. */
  const nextStep = (): { label: string; onClick: () => void } | null => {
    if (row === null || !isOpen) return null;
    if (row.state === "option" || row.state === "expired")
      return { label: "Kesinleştir", onClick: confirm };
    const due = comes.find(({ arrival_on: from }) => from <= today);
    if (due !== undefined)
      return { label: "Giriş yap", onClick: () => enter(due) };
    if (inHouse.length > 0)
      return {
        label: "Çıkış yap",
        onClick: () => setDialog({ kind: "leave", rooms: inHouse }),
      };
    const bare = comes.find(({ room }) => room === null);
    if (bare !== undefined)
      return {
        label: "Oda ata",
        onClick: () => setDialog({ kind: "assign", room: bare }),
      };
    return null;
  };
  const next = nextStep();
  const isLate = isBefore && row.arrival_on < today;
  return (
    <>
      <RecordPage
        title={row?.contact_name ?? term("booking")}
        {...(row === null
          ? {}
          : {
              reference: row.code,
              status: {
                label: labelIn(BOOKING_STATES, row.state) ?? "",
                tone: BOOKING_STATE_TONES[row.state] ?? "neutral",
              },
              meta: [
                row.code,
                `${formatDay(row.arrival_on)} – ${formatDay(row.departure_on)}`,
                `${String(row.nights)} gece`,
                rooms.length === 1
                  ? (rooms[0]?.room_title ?? rooms[0]?.type_name)
                  : `${String(row.room_count)} oda`,
              ].join(" · "),
            })}
        back={{
          label: term("booking.plural"),
          onClick: () => navigation.navigate({ view: "bookings" }),
        }}
        {...(next === null ? {} : { nextStep: { ...next, isWrite: true } })}
        actions={[
          ...(isOpen ? [write("edit", "Düzenle")] : []),
          ...(row === null
            ? []
            : [
                { ...write("message", "Mesaj yaz"), isWrite: false },
                {
                  id: "print",
                  label: "Teyidi yazdır",
                  onSelect: () =>
                    void print({ output: "confirmation", record: id }),
                },
              ]),
          ...(isOpen ? [write("add", "Oda ekle")] : []),
          ...(isBefore && row.arrival_on <= today
            ? [write("noShow", "Gelmedi")]
            : []),
          ...(isBefore
            ? [
                { ...write("cancel", "İptal et"), isDanger: true },
                { ...write("remove", "Sil"), isDanger: true },
              ]
            : []),
        ]}
        activeTabId={tab}
        onTabChange={(to) =>
          navigation.replace({ view: "booking", id, tab: to })
        }
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="booking"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              row === null ? null : (
                <>
                  {row.state === "expired" && (
                    <Alert tone="danger">
                      {`Opsiyonu ${wallText(row.option_until as string)} saatinde doldu; kesinleştirin, bitişini uzatın ya da iptal edin.`}
                    </Alert>
                  )}
                  {isLate && row.state !== "expired" && (
                    <Alert tone="danger">
                      {`${formatDay(row.arrival_on)} günü gelecekti; giriş yapın, tarihi değiştirin ya da “Gelmedi” yazın.`}
                    </Alert>
                  )}
                  {row.is_overbooked && (
                    <Alert tone="warning" title="Fazla satış">
                      {rooms
                        .map(({ overbookReason }) => overbookReason)
                        .filter(Boolean)
                        .join("; ")}
                    </Alert>
                  )}
                  <ContentCard title="Rezervasyon">
                    <FormGrid>
                      <Fact label="Giriş">{formatDay(row.arrival_on)}</Fact>
                      <Fact label="Çıkış">{formatDay(row.departure_on)}</Fact>
                      <Fact label="Tutar (KDV dahil)">
                        {moneyText(row.total)}
                      </Fact>
                      {tax > 0 && (
                        <Fact label="Konaklama vergisiyle">
                          {moneyText(row.total + tax)}
                        </Fact>
                      )}
                      {row.contract_title !== null && (
                        <Fact label="Kontrat">
                          <Reference
                            text={row.contract_title}
                            onOpen={open("contract", row.contract)}
                          />
                        </Fact>
                      )}
                      {load.data?.isAgencyPaid === true && (
                        <Fact label="Oda ücreti">
                          {row.channel_name === null
                            ? "Acenta öder"
                            : "Kanal öder"}
                        </Fact>
                      )}
                      <Fact label="Nereden geldi">
                        {row.channel_name ?? labelIn(CHANNELS, row.channel)}
                      </Fact>
                      <Fact label="Segment">
                        {labelIn(SEGMENTS, row.segment)}
                      </Fact>
                      <Fact label="Voucher no">{row.voucher_no}</Fact>
                      {row.group_name !== null && (
                        <Fact label="Grup adı">{row.group_name}</Fact>
                      )}
                      {(row.state === "option" || row.state === "expired") && (
                        <Fact label="Opsiyon bitişi">
                          {wallText(row.option_until as string)}
                        </Fact>
                      )}
                      {row.cancel_reason !== null && (
                        <Fact label="Neden kapandı" span={12}>
                          {row.cancel_reason}
                        </Fact>
                      )}
                      <Fact label="Not" span={12}>
                        {row.note}
                      </Fact>
                    </FormGrid>
                  </ContentCard>
                  <ContentCard title={term("guest")}>
                    <FormGrid>
                      <Fact label="Ad soyad">
                        <Reference
                          text={row.contact_name}
                          onOpen={open("guest", row.guest)}
                        />
                      </Fact>
                      <Fact label="Telefon">
                        {row.phone === null ? null : (
                          <PhoneWithMessage
                            phone={row.phone}
                            onWrite={ask("message")}
                          />
                        )}
                      </Fact>
                      <Fact label="E-posta">{row.email}</Fact>
                    </FormGrid>
                  </ContentCard>
                  {has("messaging") && <RemindersCard of={{ booking: id }} />}
                  <NightsCard rooms={rooms} />
                </>
              ),
          },
          {
            id: "rooms",
            label: term("room.plural"),
            count: rooms.length,
            frame: "cards",
            content: (
              <RoomsCard
                rooms={rooms}
                isLast={comes.length + inHouse.length === 1}
                onEnter={enter}
                onAct={(kind, room) => setDialog({ kind, room })}
              />
            ),
          },
          {
            id: "account",
            label: "Hesap",
            frame: "cards",
            content:
              row === null ? null : (
                <BookingAccounts
                  key={round}
                  booking={id}
                  name={row.contact_name}
                  isOpen={isOpen}
                />
              ),
          },
          {
            id: "occupants",
            label: term("occupant.plural"),
            count: rooms.reduce((sum, { guests }) => sum + guests.length, 0),
            frame: "cards",
            content: (
              <SleepersCard
                rooms={rooms}
                onPrint={(stay) =>
                  void print({ output: "registration-card", record: stay })
                }
              />
            ),
          },
          ...(has("attachments")
            ? [filesTab(ACCOMMODATION_RECORD_TYPES.booking, id)]
            : []),
        ]}
      />
      {row === null || dialog === null ? null : dialog.kind === "edit" ? (
        <HeadDialog row={row} onClose={close} onSaved={changed} />
      ) : dialog.kind === "message" ? (
        <Message
          to={bookingMessage(
            row,
            rooms,
            { total: row.total + tax, paid: load.data?.paid ?? 0 },
            company.data?.address ?? null,
            load.data?.isAgencyPaid === true
          )}
          onClose={close}
        />
      ) : dialog.kind === "add" ? (
        <AddRoomDialog
          of={load.data as BookingDetail}
          like={rooms[0] as BookingRoom}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "cancel" || dialog.kind === "noShow" ? (
        <EndDialog
          booking={id}
          name={row.contact_name}
          isNoShow={dialog.kind === "noShow"}
          onClose={close}
          onEnded={(hasMoney) => {
            changed();
            // What is given back or asked for is on the account.
            if (hasMoney)
              landing.replace({ view: "booking", id, tab: "account" });
          }}
        />
      ) : dialog.kind === "remove" ? (
        <AskFirst
          title="Rezervasyon silinsin mi?"
          description="Yanlış girilen rezervasyon içindir. Vazgeçen misafirde İptal et'i kullanın; kaydı durur."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={async () => {
            await call("bookings.booking:remove", {
              id,
              version: row.version,
            });
            toast.success("Rezervasyon silindi.");
            landing.navigate({ view: "bookings" });
          }}
        />
      ) : dialog.kind === "leave" ? (
        <CheckOutDialog
          rooms={dialog.rooms}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "checkOut" ? (
        <CheckOutDialog
          rooms={[dialog.room]}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "sleeper" ? (
        <AddSleeperDialog
          room={dialog.room}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "back" ? (
        <AskFirst
          title={`Oda ${dialog.room.room_title ?? ""} çıkışı geri alınsın mı?`}
          description="Misafir yeniden içeride görünür. Kapanan hesabı açılır, kesilmemiş fatura taslağı silinir."
          confirmLabel="Çıkışı geri al"
          isDanger={false}
          onClose={close}
          onConfirm={async () => {
            await call("stays.checkOut.reverse", {
              bookingRoom: dialog.room.id,
            });
            toast.success("Çıkış geri alındı.");
            changed();
          }}
        />
      ) : dialog.kind === "assign" ? (
        <AssignDialog room={dialog.room} onClose={close} onSaved={changed} />
      ) : dialog.kind === "move" ? (
        <MoveDialog room={dialog.room} onClose={close} onSaved={changed} />
      ) : dialog.kind === "drop" ? (
        <ReasonDialog
          title={`Odayı çıkar · ${dialog.room.room_title ?? dialog.room.type_name}`}
          description="Oda rezervasyondan çıkar ve boşa düşer; öteki odalar olduğu gibi kalır."
          submitLabel="Odayı çıkar"
          onClose={close}
          onSubmit={async (reason) => {
            await call("bookings.cancelRoom", {
              bookingRoom: dialog.room.id,
              reason,
            });
            toast.success("Oda rezervasyondan çıkarıldı.");
            changed();
          }}
        />
      ) : dialog.kind === "change" ? (
        <ChangeRoomDialog
          of={load.data as BookingDetail}
          room={dialog.room}
          onClose={close}
          onSaved={changed}
        />
      ) : null}
    </>
  );
};

/** Düzenle: who called and how it came; the contract only where agencies sell. */
const HeadDialog = ({
  row,
  onClose,
  onSaved,
}: {
  readonly row: Booking;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement | null => {
  const house = useHouse();
  const contracts = useContracts(
    house?.hasAgencies === true && row.channel_name === null
  );
  if (house === null) return null;
  const fields =
    row.state === "option" || row.state === "expired"
      ? FORM_FIELDS.bookingOption
      : FORM_FIELDS.bookingHead;
  // The contract it is sold by may be over; it is still its own.
  const own =
    row.contract === null ||
    contracts.rows.some(({ id }) => id === row.contract)
      ? []
      : [{ value: row.contract, label: row.contract_title ?? "" }];
  const options = [
    { value: "", label: "Kontratsız, genel fiyat" },
    ...own,
    ...contracts.options,
  ];
  return (
    <ProgramRecordDialog
      record="booking"
      row={row}
      fields={
        options.length > 1
          ? fields
          : fields.filter((field) => field !== "contract")
      }
      renderField={{
        contract: ({ control, label, onChange, value }) => (
          <Select<string>
            {...control}
            label={label}
            options={options}
            value={typeof value === "string" ? value : ""}
            onChange={(picked) => onChange(picked || null)}
          />
        ),
      }}
      title={`Rezervasyonu düzenle · ${row.contact_name}`}
      description="Tarih, kişi ve oda, Odalar sekmesinden değişir."
      onClose={onClose}
      onSaved={onSaved}
    />
  );
};

/** The booking's rooms, each with what is done to it now. */
const RoomsCard = ({
  rooms,
  isLast,
  onEnter,
  onAct,
}: {
  readonly rooms: readonly BookingRoom[];
  /** The one room left is not taken out: the booking is cancelled. */
  readonly isLast: boolean;
  readonly onEnter: (room: BookingRoom) => void;
  readonly onAct: (kind: RoomAct, room: BookingRoom) => void;
}): ReactElement => {
  const today = todayIso();
  const actsOf = (
    room: BookingRoom
  ): readonly { readonly label: string; readonly run: () => void }[] => {
    const change = { label: "Değiştir", run: () => onAct("change", room) };
    if (room.state === "in_house")
      return [
        { label: "Çıkış yap", run: () => onAct("checkOut", room) },
        { label: "Konaklayan ekle", run: () => onAct("sleeper", room) },
        ...(room.departure_on > today
          ? [{ label: "Oda değiştir", run: () => onAct("move", room) }]
          : []),
        change,
      ];
    if (room.canReturn)
      return [{ label: "Çıkışı geri al", run: () => onAct("back", room) }];
    if (room.state !== "active") return [];
    return [
      ...(room.arrival_on <= today && !room.is_option
        ? [{ label: "Giriş yap", run: () => onEnter(room) }]
        : []),
      ...(room.room === null
        ? [{ label: "Oda ata", run: () => onAct("assign", room) }]
        : []),
      change,
      ...(isLast ? [] : [{ label: "Çıkar", run: () => onAct("drop", room) }]),
    ];
  };
  return (
    <TableCard title="Odalar" testId="booking-rooms">
      <DataTable<BookingRoom>
        label="Odalar"
        rows={rooms}
        getRowKey={(room) => room.id}
        columns={[
          {
            key: "room",
            label: "Oda",
            isAlwaysVisible: true,
            render: (room) => room.room_title ?? "Atanmadı",
          },
          { key: "type", label: "Oda tipi", render: (room) => room.type_name },
          {
            key: "days",
            label: "Tarih",
            render: (room) =>
              `${formatDay(room.arrival_on)} – ${formatDay(room.departure_on)}`,
          },
          {
            key: "party",
            label: "Kişi",
            render: (room) => partyText(room.adults, room.children),
          },
          {
            key: "board",
            label: "Pansiyon tipi",
            render: (room) => room.boardLabel,
          },
          {
            key: "total",
            label: "Tutar",
            isMoney: true,
            render: (room) => moneyText(room.total),
          },
          {
            key: "state",
            label: "Durum",
            render: (room) => (
              <StatusBadge
                tone={BOOKING_ROOM_STATE_TONES[room.state] ?? "neutral"}
              >
                {labelIn(BOOKING_ROOM_STATES, room.state) ?? ""}
              </StatusBadge>
            ),
          },
          {
            key: "actions",
            srLabel: "İşlemler",
            isAlwaysVisible: true,
            isPrintHidden: true,
            render: (room) => (
              <span className="accommodation-row-actions">
                {actsOf(room).map(({ label, run }) => (
                  <WriteButton
                    key={label}
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.XSMALL}
                    aria-label={`${room.room_title ?? room.type_name}: ${label}`}
                    onClick={run}
                  >
                    {label}
                  </WriteButton>
                ))}
              </span>
            ),
          },
        ]}
      />
    </TableCard>
  );
};

/** What each night is sold for, a room under the other. */
const NightsCard = ({
  rooms,
}: {
  readonly rooms: readonly BookingRoom[];
}): ReactElement => (
  <TableCard title="Geceler">
    <DataTable<{ id: string; on: string; room: string; amount: number }>
      label="Geceler"
      rows={rooms.flatMap((room) =>
        room.nightly.map(({ on, amount }) => ({
          id: `${room.id}~${on}`,
          on,
          room: [room.room_title ?? room.type_name, room.boardLabel].join(
            " · "
          ),
          amount,
        }))
      )}
      getRowKey={(night) => night.id}
      columns={[
        {
          key: "on",
          label: "Gece",
          isAlwaysVisible: true,
          render: (night) => formatDay(night.on),
        },
        { key: "room", label: "Oda", render: (night) => night.room },
        {
          key: "amount",
          label: "Tutar",
          isMoney: true,
          isAlwaysVisible: true,
          render: (night) => moneyText(night.amount),
        },
      ]}
    />
  </TableCard>
);

/** Who slept in which room, from which day to which. */
const SleepersCard = ({
  rooms,
  onPrint,
}: {
  readonly rooms: readonly BookingRoom[];
  /** Prints the registration card of a stay, for the guest to sign. */
  readonly onPrint: (stay: string) => void;
}): ReactElement => (
  <TableCard title="Konaklayanlar">
    <DataTable<BookingRoom["guests"][number]>
      label="Konaklayanlar"
      rows={rooms.flatMap(({ guests }) => guests)}
      getRowKey={(guest) => guest.id}
      emptyMessage="Giriş yapılınca konaklayanlar burada görünür."
      columns={[
        {
          key: "name",
          label: "Ad soyad",
          isAlwaysVisible: true,
          render: (guest) => guest.name,
        },
        { key: "room", label: "Oda", render: (guest) => guest.room },
        {
          key: "in",
          label: "Giriş",
          render: (guest) => formatDay(guest.enteredOn),
        },
        {
          key: "out",
          label: "Çıkış",
          render: (guest) => dayText(guest.leftOn) ?? "İçeride",
        },
        {
          key: "actions",
          srLabel: "İşlemler",
          isAlwaysVisible: true,
          isPrintHidden: true,
          render: (guest) => (
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.XSMALL}
              aria-label={`${guest.name}: Kayıt kartını yazdır`}
              onClick={() => onPrint(guest.stay)}
            >
              Kayıt kartı
            </Button>
          ),
        },
      ]}
    />
  </TableCard>
);

export { BookingPage };
