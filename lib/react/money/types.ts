/** An account of a booking as `folio.folio:list` and `folio.ofBooking` answer it. */
type Account = {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly guest: string;
  readonly party_name: string;
  readonly folio_kind: string;
  readonly booking: string;
  readonly booking_code: string;
  readonly rooms: string | null;
  readonly opened_on: string;
  readonly due_on: string | null;
  readonly charged: number;
  readonly paid: number;
  readonly left: number;
  readonly state: string;
  readonly is_closed: boolean;
};
type AccountOfBooking = Account & {
  readonly isMain: boolean;
  /** What its rooms will still write on it. */
  readonly coming: number;
};
type AccountLine = {
  readonly id: string;
  readonly business_date: string;
  /** The instant it was written. */
  readonly created_at: string;
  readonly kind: string;
  readonly about: string;
  readonly description: string;
  readonly qty: number;
  readonly amount: number;
  readonly source_type: string;
  readonly source_id: string | null;
  readonly reason: string;
  /** Neither taken back nor moved. */
  readonly isStanding: boolean;
};
/** Who pays the rooms, and who the rest; null: who booked. */
type AccountRoute = {
  readonly kind: "extra" | "room";
  readonly guest: string | null;
  readonly name: string | null;
};
/** `folio.detail`. */
type AccountDetail = {
  readonly folio: Omit<AccountOfBooking, "coming">;
  readonly coming: number;
  /** What the payer owed besides this account. */
  readonly previous: number;
  readonly lines: readonly AccountLine[];
  readonly siblings: readonly {
    readonly id: string;
    readonly code: string;
    readonly title: string;
    readonly status: string;
  }[];
  readonly routes: readonly AccountRoute[];
  /** The ones that stand, drafts included; a draft has no number. */
  /** No invoice of it was issued. */
  readonly canReopen: boolean;
  readonly invoices: readonly {
    readonly id: string;
    readonly number: string | null;
  }[];
};

export type {
  Account,
  AccountDetail,
  AccountLine,
  AccountOfBooking,
  AccountRoute,
};
