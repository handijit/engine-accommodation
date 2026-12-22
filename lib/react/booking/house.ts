import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { BOARDS, hasAgencies } from "@handijitcom/engine-accommodation";

import type { Option } from "../kit";

/** What the forms of a booking follow of the house's own choices. */
type House = {
  /** Rooms are sold by their own names: no type is asked for. */
  readonly isByRoom: boolean;
  /** The board types on sale. */
  readonly boards: readonly Option[];
  readonly optionHours: number;
  /** Agencies sell its rooms by contract. */
  readonly hasAgencies: boolean;
};
const KEYS = [
  "core.businessType",
  "core.sellBy",
  "pricing.boards",
  "bookings.optionHours",
] as const;

/** The house's choices; null while they are read. */
const useHouse = (): House | null => {
  const { call, has } = useEngine();
  const load = useLoad(
    () =>
      call<Readonly<Record<string, { readonly value: unknown }>>>(
        "core.settings.get",
        { keys: KEYS }
      ),
    []
  );
  if (load.data === null) return null;
  const value = (key: (typeof KEYS)[number]): unknown =>
    load.data?.[key]?.value;
  const boards = value("pricing.boards") as readonly string[];
  return {
    isByRoom: value("core.sellBy") === "room",
    boards: BOARDS.filter((board) => boards.includes(board.value)),
    optionHours: value("bookings.optionHours") as number,
    hasAgencies:
      has("agency") && hasAgencies(value("core.businessType") as string),
  };
};

export type { House };
export { useHouse };
