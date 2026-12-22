import type { MenuItemId } from "@handijitcom/engine-accommodation";
import type { ReactNode } from "react";
import {
  BarChart,
  Brush,
  Calendar3,
  DoorOpen,
  Gear,
  House,
  JournalCheck,
  People,
  PersonBadge,
  PersonCheck,
  Tags,
  Wallet2,
} from "react-bootstrap-icons";

import type { Route } from "./routes";

type MenuItem = {
  readonly label: string;
  /** The engine's word it is called by, where a sector may say it its own way. */
  readonly term?: string;
  readonly route: Route;
  /** The other screens the item is current on (a record's page under its list). */
  readonly matches?: readonly Route["view"][];
  readonly icon: ReactNode;
};

/** Every item of the sidebar; the program's menu names those it has, in its order. */
const MENU: Readonly<Record<MenuItemId, MenuItem>> = {
  today: { label: "Bugün", route: { view: "today" }, icon: <House /> },
  calendar: {
    label: "Doluluk takvimi",
    route: { view: "calendar" },
    icon: <Calendar3 />,
  },
  bookings: {
    label: "Rezervasyonlar",
    term: "booking.plural",
    route: { view: "bookings" },
    matches: ["booking", "booking-new", "channel-import", "channel-close"],
    icon: <JournalCheck />,
  },
  occupants: {
    label: "Konaklayanlar",
    term: "occupant.plural",
    route: { view: "occupants" },
    matches: ["check-in"],
    icon: <PersonCheck />,
  },
  accounts: {
    label: "Hesaplar ve kasa",
    route: { view: "accounts" },
    matches: [
      "account",
      "invoice",
      "day-end",
      "day-ends",
      "close-day",
      "closed-days",
    ],
    icon: <Wallet2 />,
  },
  housekeeping: {
    label: "Kat hizmetleri",
    route: { view: "housekeeping" },
    icon: <Brush />,
  },
  guests: {
    label: "Misafirler",
    term: "guest.plural",
    route: { view: "guests" },
    matches: ["guest"],
    icon: <People />,
  },
  rooms: {
    label: "Odalar",
    term: "room.plural",
    route: { view: "rooms" },
    icon: <DoorOpen />,
  },
  prices: { label: "Fiyatlar", route: { view: "prices" }, icon: <Tags /> },
  staff: {
    label: "Personel",
    term: "personnel.plural",
    route: { view: "staff" },
    icon: <PersonBadge />,
  },
  reports: {
    label: "Raporlar",
    route: { view: "reports" },
    matches: ["report"],
    icon: <BarChart />,
  },
};

const SETTINGS_ITEM = {
  id: "settings",
  route: { view: "settings" } as Route,
  matches: ["import"] as const,
  icon: <Gear />,
};

export { MENU, SETTINGS_ITEM };
