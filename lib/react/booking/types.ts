/** A booking as `bookings.booking:get` answers it. */
type Booking = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly contact_name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly guest: string | null;
  readonly arrival_on: string;
  readonly departure_on: string;
  readonly nights: number;
  readonly room_count: number;
  readonly channel: string;
  readonly voucher_no: string | null;
  readonly segment: string | null;
  readonly group_name: string | null;
  readonly option_until: string | null;
  readonly note: string | null;
  readonly state: string;
  readonly total: number;
  readonly cancel_reason: string | null;
  readonly is_room_missing: boolean;
  readonly is_overbooked: boolean;
};
/** A booking's room as the lists have it (`bookings.room:list`). */
type BookingRoomRow = {
  readonly id: string;
  readonly version: number;
  readonly booking: string;
  readonly code: string;
  readonly contact_name: string;
  readonly phone: string | null;
  readonly room: string | null;
  readonly room_title: string | null;
  readonly room_type: string;
  readonly type_name: string;
  readonly arrival_on: string;
  readonly departure_on: string;
  readonly nights: number;
  readonly adults: number;
  readonly children: number;
  readonly board: string;
  readonly state: string;
  readonly is_option: boolean;
  readonly total: number;
  readonly stay: string | null;
};
type Sleeper = {
  readonly id: string;
  readonly name: string;
  readonly stay: string;
  readonly enteredOn: string;
  readonly leftOn: string | null;
  readonly room: string;
};
/** A room on its booking's page (`bookings.detail`). */
type BookingRoom = BookingRoomRow & {
  readonly boardLabel: string;
  readonly childAges: readonly number[];
  readonly nightly: readonly { readonly on: string; readonly amount: number }[];
  readonly manualReason: string;
  readonly overbookReason: string;
  readonly guests: readonly Sleeper[];
};
type BookingDetail = {
  readonly booking: Booking;
  /** Added to the rooms' price on the account. */
  readonly lodgingTax: number;
  readonly rooms: readonly BookingRoom[];
};
/** A type on sale for the days asked (`rooms.availability`). */
type TypePlace = {
  readonly id: string;
  readonly name: string;
  readonly roomCount: number;
  readonly free: number;
  readonly issue: string | null;
  readonly prices: readonly {
    readonly board: string;
    readonly label: string;
    readonly total: number;
  }[];
};

export type { Booking, BookingDetail, BookingRoom, BookingRoomRow, TypePlace };
