import type { Row } from "@handijitcom/data";
import { addDays } from "@handijitcom/date";
import { accommodationError } from "@handijitcom/engine-accommodation";
import type {
  ChildRate,
  EarlyBooking,
  StayDays,
} from "@handijitcom/engine-accommodation";

import { shownDay } from "./money";
import type { AccommodationWorld } from "./world";

/** An agency's contract as the sale reads it. */
type Contract = {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly name: string;
  /** The agency's account. */
  readonly account: string;
  readonly startsOn: string;
  /** The last night it is for. */
  readonly endsOn: string;
  /** The agency's share of the price, in hundredths of a percent; 0: its prices are net. */
  readonly commission: number;
  /** Empty: the house's own rule. */
  readonly childRates: readonly ChildRate[];
  readonly early: readonly EarlyBooking[];
  readonly releaseDays: number;
  readonly status: "draft" | "active" | "ended";
};

const needContract = (
  { data }: Pick<AccommodationWorld, "data">,
  id: string
): Contract => {
  const row = data.db
    .prepare(
      "SELECT * FROM accommodation_agency_contract WHERE id = ? AND deleted_at IS NULL"
    )
    .get(id) as Row | undefined;
  if (row === undefined)
    throw accommodationError(
      "NOT_FOUND",
      "Acenta kontratı bulunamadı.",
      "contract"
    );
  return {
    id,
    version: row["version"] as number,
    code: row["code"] as string,
    name: row["name"] as string,
    account: row["account_id"] as string,
    startsOn: row["starts_on"] as string,
    endsOn: row["ends_on"] as string,
    commission: row["commission_pct"] as number,
    childRates: JSON.parse(row["child_ages_json"] as string) as ChildRate[],
    early: JSON.parse(row["early_booking_json"] as string) as EarlyBooking[],
    releaseDays: row["release_days"] as number,
    status: row["status"] as Contract["status"],
  };
};

/** The contract a new sale is made by: one in force. */
const contractForSale = (
  world: Pick<AccommodationWorld, "data">,
  id: string
): Contract => {
  const contract = needContract(world, id);
  if (contract.status !== "active")
    throw accommodationError(
      "WRONG_STATUS",
      "Bu kontrat yürürlükte değil; önce kontratı yürürlüğe koyun.",
      "contract"
    );
  return contract;
};

/** Refuses nights the contract is not for. */
const refuseOutside = (
  { endsOn, startsOn }: Contract,
  { arrivalOn, departureOn }: StayDays
): void => {
  // The last night of a stay is the one before its departure.
  if (arrivalOn >= startsOn && addDays(departureOn, -1) <= endsOn) return;
  throw accommodationError(
    "INVALID",
    `Kontrat ${shownDay(startsOn)} – ${shownDay(endsOn)} gecelerini kapsıyor; tarihi değiştirin ya da anlaşılan tutarı yazın.`,
    "contract",
    { reason: "contractDays" }
  );
};

export type { Contract };
export { contractForSale, needContract, refuseOutside };
