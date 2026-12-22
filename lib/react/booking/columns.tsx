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

/** A booking's row wherever it is listed; on a guest's page without the name. */
const bookingColumns = ({
  hasOption = false,
  hasReason = false,
  isOfGuest = false,
} = {}): readonly DataTableColumn<Booking>[] => [
  { key: "code", label: "No", render: (row) => row.code },
  ...(isOfGuest
    ? []
    : [
        {
          key: "name",
          label: "Ad soyad",
          isAlwaysVisible: true,
          render: (row: Booking) => row.contact_name,
        },
      ]),
  {
    key: "arrival",
    label: "Giriş",
    isAlwaysVisible: true,
    render: (row) => formatDay(row.arrival_on),
  },
  {
    key: "departure",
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
    key: "rooms",
    label: "Oda",
    isNumeric: true,
    render: (row) => row.room_count,
  },
  ...(hasOption
    ? [
        {
          key: "until",
          label: "Opsiyon bitişi",
          render: (row: Booking) =>
            row.option_until === null ? "–" : wallText(row.option_until),
        },
      ]
    : []),
  ...(hasReason
    ? [
        {
          key: "reason",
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

export { bookingColumns };
