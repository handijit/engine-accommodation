import type { FieldIssue } from "@handijitcom/data";
import { isTckn } from "@handijitcom/tr";
import { COUNTRIES } from "@handijitcom/tr-codes";

/** What a guest shows who they are with (`accommodation_stay_guest.id_kind`). */
const ID_KINDS = Object.freeze([
  { value: "tckn", label: "T.C. kimlik no" },
  { value: "passport", label: "Pasaport" },
  { value: "id_card", label: "Kimlik kartı (yabancı)" },
  { value: "other", label: "Diğer belge" },
] as const);

const GENDERS = Object.freeze([
  { value: "f", label: "Kadın" },
  { value: "m", label: "Erkek" },
] as const);

const TURKEY = "TR";

const names = new Intl.DisplayNames(["tr"], { type: "region" });
/** A country's name as the user reads it. */
const nationalityName = (code: string): string => names.of(code) as string;
/** The countries a guest may be of: Türkiye first, the others by their names. */
const NATIONALITIES: readonly {
  readonly value: string;
  readonly label: string;
}[] = Object.freeze(
  COUNTRIES.filter(({ code }) => /^[A-Z]{2}$/.test(code))
    .map(({ code }) => ({ value: code, label: nationalityName(code) }))
    .sort((one, other) =>
      one.value === TURKEY
        ? -1
        : other.value === TURKEY
          ? 1
          : one.label.localeCompare(other.label, "tr")
    )
);

/** A guest of a room as the register keeps them (1774 md. 2; engine document section 7.4). */
type GuestIdentity = {
  readonly firstName: string;
  readonly lastName: string;
  readonly nationality: string;
  readonly idKind: (typeof ID_KINDS)[number]["value"];
  readonly idNo: string;
  readonly birthOn: string | null;
  readonly gender: "" | "f" | "m";
  readonly fatherName: string;
  readonly motherName: string;
  /** A child without a paper of their own, entered with the parent. */
  readonly isWithParent: boolean;
};

/** What is missing or wrong of a guest's identity; none lets the guest in (section 3.4/7). */
const identityIssues = (guest: GuestIdentity): FieldIssue[] => {
  const issues: FieldIssue[] = [];
  if (guest.firstName.trim() === "")
    issues.push({ field: "firstName", message: "Adını yazın." });
  if (guest.lastName.trim() === "")
    issues.push({ field: "lastName", message: "Soyadını yazın." });
  if (guest.isWithParent) return issues;
  if (guest.nationality === TURKEY && guest.idKind !== "tckn")
    issues.push({
      field: "idKind",
      message: "Türkiye vatandaşının T.C. kimlik numarası yazılır.",
    });
  else if (guest.idNo.trim() === "")
    issues.push({ field: "idNo", message: "Belge numarasını yazın." });
  else if (guest.idKind === "tckn" && !isTckn(guest.idNo))
    issues.push({
      field: "idNo",
      message: "T.C. kimlik numarası 11 hanedir; numarayı kontrol edin.",
    });
  return issues;
};

export type { GuestIdentity };
export {
  GENDERS,
  ID_KINDS,
  identityIssues,
  NATIONALITIES,
  nationalityName,
  TURKEY,
};
