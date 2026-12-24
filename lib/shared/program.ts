import { checkProfile } from "@handijitcom/engine-kit";
import type { TermWords, TextRef } from "@handijitcom/engine-kit";

import { MODULE_LIST, MODULE_NEEDS } from "./modules";
import { ENGINE_TERMS } from "./terms";

/** The sidebar's items the engine has, Bugün first and Raporlar last. */
const MENU_ITEMS = Object.freeze([
  "today",
  "calendar",
  "bookings",
  "occupants",
  "accounts",
  "housekeeping",
  "guests",
  "rooms",
  "prices",
  "staff",
  "reports",
] as const);

type MenuItemId = (typeof MENU_ITEMS)[number];

/** The module an item's page is of; the others every program has. */
const ITEM_MODULES: Readonly<Partial<Record<MenuItemId, string>>> = {
  calendar: "bookings",
  bookings: "bookings",
  occupants: "stays",
  accounts: "folio",
  housekeeping: "housekeeping",
  guests: "party",
  rooms: "rooms",
  prices: "pricing",
  staff: "staff",
};

/** What a program's sector file says (engine document section 8). */
type AccommodationProgramSpec = {
  /** The program's id at Han Dijit; it names its licence, backups and update feed. */
  readonly id: string;
  /** The name people see, ASCII. */
  readonly name: string;
  /** The logo's pictogram (`@handijitcom/program-identity`). */
  readonly glyph: string;
  /** The sidebar, in order; default every item its modules have a page for. */
  readonly menu?: readonly MenuItemId[];
  /** The program's modules; default every module of the engine. */
  readonly modules?: readonly string[];
  /** The sector's words over the engine's. */
  readonly terms?: TermWords;
  /**
   * Ayarlar › Firma › "KDV oranı" until the user writes another, in hundredths of a percent; %20 by
   * default. A night keeps the rate the law gives it.
   */
  readonly vatRate?: number;
};

/** A program on the engine: the one object its three processes read. */
type AccommodationProgramDefinition = Readonly<
  Required<AccommodationProgramSpec>
> & {
  readonly isModuleOn: (module: string) => boolean;
  /** A word of the program; the key itself when it has none. */
  readonly term: (key: string) => string;
  /** The same for the screens: undefined when the program has none. */
  readonly lookup: (key: string) => string | undefined;
  /** A text of a definition as the user reads it: a term said in the program's words. */
  readonly text: (ref: TextRef) => string;
};

/** Builds a program from its sector's definition; a mistake in it is a `TypeError` at start. */
const defineAccommodationProgram = ({
  id,
  name,
  glyph,
  modules = MODULE_LIST,
  menu = MENU_ITEMS.filter((item) =>
    modules.includes(ITEM_MODULES[item] ?? "core")
  ),
  terms = {},
  vatRate = 2_000,
}: AccommodationProgramSpec): AccommodationProgramDefinition => {
  checkProfile(
    { menu, modules },
    {
      owner: "defineAccommodationProgram",
      knownItems: MENU_ITEMS,
      knownModules: MODULE_LIST,
      moduleNeeds: MODULE_NEEDS,
    }
  );
  const term = ENGINE_TERMS.of(terms);
  return Object.freeze({
    id,
    name,
    glyph,
    menu,
    modules,
    terms: ENGINE_TERMS.all(terms),
    vatRate,
    isModuleOn: (module: string) => modules.includes(module),
    term,
    lookup: ENGINE_TERMS.lookup(terms),
    text: (ref: TextRef) => (typeof ref === "string" ? ref : term(ref.term)),
  });
};

export type {
  MenuItemId,
  AccommodationProgramDefinition,
  AccommodationProgramSpec,
};
export { defineAccommodationProgram, MENU_ITEMS };
