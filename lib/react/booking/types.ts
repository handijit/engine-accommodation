import type { Discount } from "@handijitcom/engine-accommodation";

/** A booking as `bookings.booking:get` answers it. */
type Booking = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly contact_name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly guest: string | null;
  readonly contract: string | null;
  readonly contract_title: string | null;
  /** The sales channel whose list it was taken from. */
  readonly channel_name: string | null;
  readonly arrival_on: string;
  readonly departure_on: string;
  readonly nights: number;
  readonly room_count: number;
  readonly channel: string;
  readonly voucher_no: string | null;
  readonly group_name: string | null;
  readonly option_until: string | null;
  readonly note: string | null;
  readonly state: string;
  /** What its rooms come to. */
  readonly total: number;
  /** Everything on its accounts, the nights still to come and the tax in it. */
  readonly amount: number;
  /** What the discount of all of it takes off; null: none. */
  readonly discount: number | null;
  /** In hundredths of a percent; null: an amount was given, or nothing. */
  readonly discount_rate: number | null;
  readonly paid: number;
  readonly left: number;
  /** The numbers of its rooms; null: none is given yet. */
  readonly room_codes: string | null;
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
  /** What the guest still has to pay on the whole booking. */
  readonly left: number;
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
  /** Its check-out can be taken back. */
  readonly canReturn: boolean;
  /** Its check-in was today and can be taken back. */
  readonly canUndoEntry: boolean;
  readonly guests: readonly Sleeper[];
};
type BookingDetail = {
  readonly booking: Booking;
  /** The day it was booked on: a contract's early booking discount goes by it. */
  readonly bookedOn: string;
  /** The rooms are on the agency's account, not on the guest's. */
  readonly isAgencyPaid: boolean;
  /** What the guest has paid on it so far. */
  readonly paid: number;
  /** The discount of all of it as it was given; null: none. */
  readonly discount: Discount | null;
  /** What it takes off the rooms with their tax. */
  readonly roomsDiscount: number;
  /** The most a discount can be: the guest's own share; `refusal` says why there is none. */
  readonly discountable: {
    readonly most: number;
    readonly refusal: string | null;
    /** One given already cannot be taken off either. */
    readonly closed: boolean;
  };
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
  /** What an agency's contract has left of its own rooms; null: it has no number. */
  readonly allotment: number | null;
  /** Nothing is left but what the agencies keep. */
  readonly isHeld: boolean;
  readonly issue: string | null;
  readonly prices: readonly {
    readonly board: string;
    readonly label: string;
    readonly total: number;
  }[];
};

export type { Booking, BookingDetail, BookingRoom, BookingRoomRow, TypePlace };
