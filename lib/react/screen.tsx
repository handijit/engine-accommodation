import type { ProgramBridge } from "@handijitcom/app-kit";
import { ImportPage } from "@handijitcom/app-kit/program-react";
import { omit } from "@handijitcom/engine-accommodation";
import type { ReactElement } from "react";

import { CalendarPage } from "./booking/calendar";
import { BookingsPage } from "./booking/list";
import { BookingNewPage } from "./booking/new";
import { BookingPage } from "./booking/page";
import { ChannelClosePage } from "./channels/close";
import { ChannelImportPage } from "./channels/import";
import { HousekeepingPage } from "./housekeeping/page";
import { AccountPage } from "./money/account";
import { AccountsPage } from "./money/accounts";
import { ClosedDaysPage, CloseDayPage } from "./money/close-day";
import { DayEndPage, DayEndsPage } from "./money/day-end";
import { InvoicePage } from "./money/invoice";
import { ContractPage } from "./pages/ContractPage";
import { GuestPage } from "./pages/GuestPage";
import { GuestsPage } from "./pages/GuestsPage";
import { PricesPage } from "./pages/PricesPage";
import { ReportDetailScreen, ReportsScreen } from "./pages/ReportsScreen";
import { RoomsPage } from "./pages/RoomsPage";
import { SettingsScreen } from "./pages/SettingsScreen";
import { StaffPage } from "./pages/StaffPage";
import { TodayPage } from "./pages/TodayPage";
import { CheckInPage } from "./stay/check-in";
import { OccupantsPage } from "./stay/list";
import type { Route } from "./routes";

/** The screen of a route. */
const Screen = ({
  route,
  bridge,
  hasClosing,
}: {
  readonly route: Route;
  readonly bridge: ProgramBridge;
  /** The house closes its days. */
  readonly hasClosing: boolean;
}): ReactElement => {
  switch (route.view) {
    case "today":
      return <TodayPage />;
    case "calendar":
      return (
        <CalendarPage
          key={String(route.isAsking ?? false)}
          {...omit(route, "view")}
        />
      );
    case "bookings":
      return <BookingsPage {...omit(route, "view")} />;
    case "channel-import":
      return <ChannelImportPage {...omit(route, "view")} />;
    case "channel-close":
      return <ChannelClosePage />;
    case "booking-new":
      return <BookingNewPage {...omit(route, "view")} />;
    case "booking":
      return <BookingPage key={route.id} {...omit(route, "view")} />;
    case "occupants":
      return <OccupantsPage {...omit(route, "view")} />;
    case "check-in":
      return <CheckInPage key={route.id} id={route.id} />;
    case "accounts":
      return <AccountsPage hasClosing={hasClosing} {...omit(route, "view")} />;
    case "account":
      return <AccountPage key={route.id} id={route.id} />;
    case "invoice":
      return <InvoicePage key={route.id} id={route.id} />;
    case "day-end":
      return <DayEndPage {...omit(route, "view")} />;
    case "day-ends":
      return <DayEndsPage />;
    case "close-day":
      return <CloseDayPage />;
    case "closed-days":
      return <ClosedDaysPage />;
    case "guests":
      return (
        <GuestsPage
          key={String(route.isAdding ?? false)}
          {...omit(route, "view")}
        />
      );
    case "guest":
      return <GuestPage key={route.id} {...omit(route, "view")} />;
    case "rooms":
      return <RoomsPage {...omit(route, "view")} />;
    case "housekeeping":
      return <HousekeepingPage {...omit(route, "view")} />;
    case "staff":
      return <StaffPage {...omit(route, "view")} />;
    case "prices":
      return <PricesPage {...omit(route, "view")} />;
    case "contract":
      return <ContractPage key={route.id} {...omit(route, "view")} />;
    case "reports":
      return <ReportsScreen />;
    case "report":
      return <ReportDetailScreen key={route.id} id={route.id} />;
    case "import":
      return <ImportPage />;
    case "settings":
      // Not keyed by the section: a screen drawn anew would lose its unsaved fields.
      return <SettingsScreen bridge={bridge} {...omit(route, "view")} />;
  }
};

export { Screen };
