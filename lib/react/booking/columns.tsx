import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  BOOKING_STATE_TONES,
  BOOKING_STATES,
  CHANNELS,
} from "@handijitcom/engine-accommodation";
import { formatPhone, StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";

import { amountText, labelIn, LeftText, moneyText, wallText } from "../kit";
import type { Booking } from "./types";

/** Where a booking is still to be changed. */
const OPEN_STATES: readonly string[] = [
  "option",
  "expired",
  "confirmed",
  "in_house",
];

/** What no longer changes: a booking that is over; what is sold by a contract came from its agency. */
const isBookingClosed = ({ contract, state }: Booking, key: string): boolean =>
  !OPEN_STATES.includes(state) || (key === "channel" && contract !== null);

const ROOM: DataTableColumn<Booking> = {
  key: "room_codes",
  label: "Oda",
  readOnly: "page",
  render: (row) => row.room_codes ?? `${String(row.room_count)} oda, no yok`,
};
const ARRIVAL: DataTableColumn<Booking> = {
  key: "arrival_on",
  readOnly: "page",
  label: "Giriş",
  isAlwaysVisible: true,
  render: (row) => formatDay(row.arrival_on),
};

/**
 * A booking's row wherever it is listed. On a guest's page it has no name and begins with its day:
 * the first column opens the booking, and a room's number there would promise the room. Its days
 * change on its page, where each room has its own.
 */
const bookingColumns = ({
  hasOption = false,
  hasReason = false,
  isOfGuest = false,
} = {}): readonly DataTableColumn<Booking>[] => [
  ...(isOfGuest
    ? []
    : [
        {
          key: "contact_name",
          readOnly: "page" as const,
          label: "Ad soyad",
          isAlwaysVisible: true,
          render: (row: Booking) => row.contact_name,
        },
      ]),
  ...(isOfGuest ? [ARRIVAL, ROOM] : [ROOM, ARRIVAL]),
  {
    key: "departure_on",
    readOnly: "page",
    label: "Çıkış",
    render: (row) => formatDay(row.departure_on),
  },
  {
    key: "nights",
    label: "Gece",
    isNumeric: true,
    render: (row) => row.nights,
  },
  {
    key: "discount",
    label: "İskonto",
    isMoney: true,
    render: ({ discount, discount_rate: rate }) =>
      discount === null
        ? "–"
        : [
            rate === null ? null : `%${(rate / 100).toLocaleString("tr-TR")}`,
            moneyText(discount),
          ]
            .filter(Boolean)
            .join(" · "),
  },
  {
    key: "amount",
    label: "Tutar",
    isMoney: true,
    render: (row) => amountText(row.amount),
  },
  {
    key: "paid",
    label: "Ödenen",
    isMoney: true,
    render: (row) => amountText(row.paid),
  },
  {
    key: "left",
    label: "Kalan",
    isMoney: true,
    render: (row) => <LeftText kurus={row.left} />,
  },
  {
    key: "state",
    label: "Durum",
    render: (row) => (
      <StatusBadge
        tone={
          row.is_overbooked
            ? "danger"
            : (BOOKING_STATE_TONES[row.state] ?? "neutral")
        }
      >
        {[
          labelIn(BOOKING_STATES, row.state),
          row.is_overbooked
            ? "fazla satış"
            : row.is_room_missing && row.arrival_on <= todayIso()
              ? "odası yok"
              : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </StatusBadge>
    ),
  },
  ...(hasOption
    ? [
        {
          key: "option_until",
          label: "Opsiyon bitişi",
          render: (row: Booking) =>
            row.option_until === null ? "–" : wallText(row.option_until),
        },
      ]
    : []),
  ...(hasReason
    ? [
        {
          key: "cancel_reason",
          readOnly: "log" as const,
          label: "Neden",
          render: (row: Booking) => row.cancel_reason ?? "–",
        },
      ]
    : []),
  ...(isOfGuest
    ? []
    : [
        {
          key: "phone",
          label: "Telefon",
          render: (row: Booking) =>
            row.phone === null ? "–" : formatPhone(row.phone),
        },
      ]),
  {
    key: "channel",
    label: "Nereden geldi",
    render: (row) =>
      row.channel_name ??
      row.contract_title ??
      labelIn(CHANNELS, row.channel) ??
      "–",
  },
  { key: "code", label: "No", readOnly: "computed", render: (row) => row.code },
];

export { bookingColumns, isBookingClosed, OPEN_STATES };
