import type { SettingsSectionId } from "@handijitcom/app-kit/react";

type BookingsTab =
  "option" | "confirmed" | "today" | "cancelled" | "all" | "channels" | "rules";
type OccupantsTab =
  "arriving" | "in" | "leaving" | "breakfast" | "notices" | "all";
type HousekeepingTab = "board" | "lost" | "closed";
type StaffTab = "active" | "left";
type GuestsTab =
  "person" | "company" | "agency" | "debtors" | "blacklisted" | "all";
type RoomsTab = "rooms" | "types" | "blocks";
type AccountsTab = "open" | "closed" | "invoices" | "till" | "book";
type PricesTab = "list" | "contracts" | "extras" | "rules";

/** What a new booking starts from: a place of the calendar, an answer of "Müsaitlik sor", a guest. */
type BookingStart = {
  readonly arrivalOn?: string;
  readonly departureOn?: string;
  readonly roomType?: string;
  readonly room?: string;
  readonly adults?: number;
  readonly childAges?: readonly number[];
  readonly board?: string;
  readonly guest?: string;
  /** The agency's contract it is sold by. */
  readonly contract?: string;
};

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | {
      readonly view: "calendar";
      /** "Müsaitlik sor" stands open (F2). */
      readonly isAsking?: boolean;
    }
  | { readonly view: "bookings"; readonly tab?: BookingsTab }
  | {
      readonly view: "channel-import";
      /** The channel whose list is taken; none: it is chosen there. */
      readonly channel?: string;
    }
  | { readonly view: "channel-close" }
  | { readonly view: "booking-new"; readonly start?: BookingStart }
  | {
      readonly view: "booking";
      readonly id: string;
      /** `summary`, `rooms`, `account`, `occupants`. */
      readonly tab?: string;
    }
  | { readonly view: "occupants"; readonly tab?: OccupantsTab }
  | {
      readonly view: "check-in";
      /** The booking's room that is entered. */
      readonly id: string;
    }
  | {
      readonly view: "guests";
      readonly tab?: GuestsTab;
      readonly isAdding?: boolean;
    }
  | {
      readonly view: "guest";
      readonly id: string;
      /** `summary`, `bookings`, `contracts` (an agency's), `account`. */
      readonly tab?: string;
    }
  | { readonly view: "accounts"; readonly tab?: AccountsTab }
  | { readonly view: "account"; readonly id: string }
  | { readonly view: "invoice"; readonly id: string }
  | { readonly view: "day-end" }
  | { readonly view: "day-ends" }
  | { readonly view: "close-day" }
  | { readonly view: "closed-days" }
  | { readonly view: "rooms"; readonly tab?: RoomsTab }
  | { readonly view: "housekeeping"; readonly tab?: HousekeepingTab }
  | { readonly view: "staff"; readonly tab?: StaffTab }
  | { readonly view: "prices"; readonly tab?: PricesTab }
  | {
      readonly view: "contract";
      readonly id: string;
      /** `summary`, `prices`, `allotment`, `rules`, `bookings`. */
      readonly tab?: string;
    }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSectionId };

/**
 * The screens that are a form from the start: a read-only program opens none of them. "Günü kapat" shows
 * what keeps the day open and its income beside its fields, so it stays open to be read.
 */
const isWriteRoute = (route: Route): boolean => {
  switch (route.view) {
    case "booking-new":
    case "check-in":
    case "channel-import":
    case "import":
      return true;
    case "guests":
      return route.isAdding === true;
    default:
      return false;
  }
};

export type {
  AccountsTab,
  BookingStart,
  BookingsTab,
  GuestsTab,
  HousekeepingTab,
  OccupantsTab,
  PricesTab,
  RoomsTab,
  Route,
  StaffTab,
};
export { isWriteRoute };
