import { createProgramClient } from "@handijitcom/app-kit";
import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  createHelpScreenOf,
  DayStart,
  EngineProvider,
  FirstStart,
  ImportPage,
  ProgramFrame,
  ProgramSearch,
} from "@handijitcom/app-kit/program-react";
import type { ProgramFrameProps } from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import type { SearchHit } from "@handijitcom/app-kit/react";
import { createAttachmentClient } from "@handijitcom/domain-attachment";
import {
  ALL_RECORDS,
  ATTACHMENTS_CHANNEL,
  BUSINESS_TYPES,
  isDayClosed,
  isHousekept,
  omit,
} from "@handijitcom/engine-accommodation";
import type { AccommodationProgramDefinition } from "@handijitcom/engine-accommodation";
import { useEffect, useMemo, useState } from "react";
import type { FC, ReactNode } from "react";

import { CalendarPage } from "./booking/calendar";
import { BookingsPage } from "./booking/list";
import { BookingNewPage } from "./booking/new";
import { BookingPage } from "./booking/page";
import { ChannelClosePage } from "./channels/close";
import { ChannelImportPage } from "./channels/import";
import { HELP } from "./help";
import { HousekeepingPage } from "./housekeeping/page";
import { AttachmentsContext } from "./kit";
import { MENU, SETTINGS_ITEM } from "./menu";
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
import type { Route } from "./routes";
import { CheckInPage } from "./stay/check-in";
import { OccupantsPage } from "./stay/list";
import { toursOf } from "./tours";

type AccommodationProgramProps = {
  readonly program: AccommodationProgramDefinition;
  /** The page's `window.desktop` as a client (`createClient()` of electron/renderer). */
  readonly bridge: ProgramBridge;
};

/** The page of what the search found (`shell.search`). */
const routeOf = ({ kind, id }: SearchHit): Route | null => {
  switch (kind) {
    case "guest":
    case "booking":
      return { view: kind, id: String(id) };
    case "room":
      return { view: "rooms" };
    default:
      return null;
  }
};

type Command = "ask" | "new";

/** Runs a shortcut where the navigation is known: inside the frame. */
const RunCommand = ({
  command,
  onDone,
}: {
  readonly command: Command;
  readonly onDone: () => void;
}): null => {
  const navigation = useNavigation<Route>();
  useEffect(() => {
    onDone();
    navigation.navigate(
      command === "ask"
        ? { view: "calendar", isAsking: true }
        : { view: "booking-new" }
    );
    // Once, when the key was pressed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command]);
  return null;
};

/** What the house is, asked once at the first start: rooms are sold by type or by name. */
const SETUP = {
  label: "İşletmeniz",
  description:
    "Otelde rezervasyon oda tipine, pansiyonda ve butik otelde doğrudan odaya yapılır.",
  options: BUSINESS_TYPES,
  save: (
    [businessType]: readonly string[],
    call: (channel: string, input?: unknown) => Promise<unknown>
  ) => call("core.businessType.apply", { businessType }),
};

/** The pages only a house with staff of its own has (ux/accommodation.md section 1). */
const STAFFED: readonly string[] = ["housekeeping", "staff"];

/** A whole program on the engine: app-kit's frame with the program's menu and screens. */
const AccommodationProgram: FC<AccommodationProgramProps> = ({
  program,
  bridge,
}) => {
  const glyph = program.glyph as ProgramFrameProps<Route>["glyph"];
  // The kind of house is chosen at the first start: its menu has no page the kind does not use.
  const [businessType, setBusinessType] = useState("hotel");
  useEffect(() => {
    void createProgramClient(bridge)
      .run<Record<string, { readonly value: string } | undefined>>(
        "core.settings.get",
        { keys: ["core.businessType"] }
      )
      .then(
        (read) => setBusinessType(read["core.businessType"]?.value ?? "hotel"),
        // Data that does not open has its own screen.
        () => undefined
      );
  }, [bridge]);
  const setup = useMemo(
    () => ({
      ...SETUP,
      save: async (...[chosen, call]: Parameters<typeof SETUP.save>) => {
        await SETUP.save(chosen, call);
        setBusinessType(chosen[0] ?? "hotel");
      },
    }),
    []
  );
  const shown = useMemo(
    () =>
      program.menu.filter(
        (id) => isHousekept(businessType) || !STAFFED.includes(id)
      ),
    [businessType, program]
  );
  const items = useMemo(
    () =>
      shown.map((id) => {
        const { term, label, ...item } = MENU[id];
        return {
          id,
          ...item,
          label: term === undefined ? label : program.term(term),
        };
      }),
    [program, shown]
  );
  const files = useMemo(
    () =>
      program.isModuleOn("attachments")
        ? createAttachmentClient(
            (method, args) =>
              bridge.invoke(ATTACHMENTS_CHANNEL, { method, args }) as never
          )
        : null,
    [bridge, program]
  );
  const helpScreenOf = useMemo(
    () => createHelpScreenOf([...items, SETTINGS_ITEM]),
    [items]
  );
  const tours = useMemo(
    () =>
      toursOf(
        { menu: shown },
        Object.fromEntries(items.map(({ id, label }) => [id, label]))
      ),
    [items, shown]
  );
  const [command, setCommand] = useState<Command | null>(null);
  const shortcuts = useMemo(
    () => [
      {
        id: "accommodation.new",
        shortcut: "Mod+N",
        label: "Yeni rezervasyon",
        group: "Program",
        run: () => setCommand("new"),
      },
      {
        id: "accommodation.ask",
        shortcut: "F2",
        label: "Müsaitlik sor",
        group: "Program",
        run: () => setCommand("ask"),
      },
    ],
    []
  );
  const screenOf = (route: Route): ReactNode => {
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
        return (
          <AccountsPage
            hasClosing={
              program.isModuleOn("nightaudit") && isDayClosed(businessType)
            }
            {...omit(route, "view")}
          />
        );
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
  return (
    <ProgramFrame<Route>
      name={program.name}
      glyph={glyph}
      bridge={bridge}
      initial={{ view: "today" }}
      items={items}
      settings={SETTINGS_ITEM}
      shortcuts={shortcuts}
      search={
        <ProgramSearch<Route>
          routeOf={routeOf}
          placeholder="Misafir, telefon, rezervasyon no ya da oda ara"
          kindLabels={{
            guest: program.term("guest"),
            booking: program.term("booking"),
            room: program.term("room"),
          }}
        />
      }
      help={HELP}
      tours={tours}
      helpScreenOf={helpScreenOf}
      firstRun={(done) => (
        <FirstStart
          name={program.name}
          glyph={glyph}
          objects="odalar, misafirler ve rezervasyonlar"
          setup={setup}
          done={done}
        />
      )}
    >
      {(route) => (
        <EngineProvider
          profile={program}
          terms={program.lookup}
          records={ALL_RECORDS}
        >
          <AttachmentsContext value={files}>
            {command !== null && (
              <RunCommand command={command} onDone={() => setCommand(null)} />
            )}
            {/* The nights that are over are on the accounts before a screen counts them. */}
            <DayStart channel="folio.postNights">
              {/* And the morning's rooms are listed before the board draws them. */}
              {program.isModuleOn("housekeeping") ? (
                <DayStart channel="housekeeping.plan">
                  {screenOf(route)}
                </DayStart>
              ) : (
                screenOf(route)
              )}
            </DayStart>
          </AttachmentsContext>
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export type { AccommodationProgramProps };
export { AccommodationProgram };
