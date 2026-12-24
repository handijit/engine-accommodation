import { formatDay, formatMoney, todayIso } from "@handijitcom/app-kit";
import {
  BOOKING_STATE_TONES,
  BOOKING_STATES,
  CHANNELS,
} from "@handijitcom/engine-accommodation";
import { StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";

import { labelIn, wallText } from "../kit";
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

/**
 * A booking's row wherever it is listed; on a guest's page without the name. Its days change on
 * its page, where each room has its own.
 */
const bookingColumns = ({
  hasOption = false,
  hasReason = false,
  isOfGuest = false,
} = {}): readonly DataTableColumn<Booking>[] => [
  { key: "code", label: "No", readOnly: "computed", render: (row) => row.code },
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
  {
    key: "arrival_on",
    readOnly: "page",
    label: "Giriş",
    isAlwaysVisible: true,
    render: (row) => formatDay(row.arrival_on),
  },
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
    key: "room_count",
    label: "Oda",
    isNumeric: true,
    render: (row) => row.room_count,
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
    : [
        {
          key: "channel",
          label: "Nereden geldi",
          render: (row: Booking) => labelIn(CHANNELS, row.channel) ?? "–",
        },
      ]),
  {
    key: "total",
    label: "Tutar",
    isMoney: true,
    render: (row) => formatMoney(row.total as never),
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
];

export { bookingColumns, isBookingClosed, OPEN_STATES };
