/** A day as a person types it (`text`) and as a date cell of Excel keeps it. */
type Day = { readonly text: string; readonly at: Date };
const day = (iso: string): Day => ({
  text: iso.split("-").reverse().join("."),
  at: new Date(`${iso}T00:00Z`),
});
/** An amount as a person types it, and as a number cell. */
type Amount = { readonly text: string; readonly value: number };
const amount = (value: number): Amount => ({
  text: value.toLocaleString("tr"),
  value,
});
type ImportFile = {
  /** The kind as "Ne aktarılacak?" names it. */
  readonly label: string;
  readonly channel: string;
  /** The menu item its list is under. */
  readonly menu: string;
  readonly headers: readonly string[];
  readonly row: readonly (string | Day | Amount)[];
  /** What the list shows of the row. */
  readonly seen: string;
  /** Some of the row as it is kept. */
  readonly kept: Readonly<Record<string, unknown>>;
};

/** A file of every kind the import takes, its columns named as houses name them. */
const IMPORT_FILES: readonly ImportFile[] = [
  {
    label: "Misafirler",
    channel: "party.account",
    menu: "Misafirler",
    headers: ["Misafir adı", "Cep telefonu", "Uyruk", "Önceki borcu"],
    row: ["Ece Karaca", "0532 610 44 18", "Türkiye", amount(1250.5)],
    seen: "Ece Karaca",
    kept: { name: "Ece Karaca", phone: "+905326104418", nationality: "TR" },
  },
  {
    label: "Odalar",
    channel: "rooms.room",
    menu: "Odalar",
    headers: ["Oda no", "Oda tipi", "Kat"],
    row: ["305", "Standart", "3"],
    seen: "305",
    kept: { code: "305", floor: "3", type_name: "Standart" },
  },
  {
    label: "Ek hizmetler",
    channel: "pricing.extra",
    menu: "Fiyatlar",
    headers: ["Hizmet", "Fiyat", "Birim", "KDV"],
    row: ["Havaalanı transferi", amount(1250.5), "Kişi", "20"],
    seen: "Havaalanı transferi",
    kept: { sale_price: 12_505_000, per: "person", vat_rate: 2_000 },
  },
  {
    label: "Fiyat listesi",
    channel: "pricing.price",
    menu: "Fiyatlar",
    headers: ["Oda tipi", "Pansiyon", "Gece fiyatı", "Hafta sonu", "Ek kişi"],
    row: [
      "Standart",
      "Yarım pansiyon",
      amount(3450.5),
      amount(3900),
      amount(1200),
    ],
    seen: "Yarım pansiyon",
    kept: { board: "HB", price: 345_050, weekend: 390_000, extra: 120_000 },
  },
  {
    label: "Rezervasyonlar",
    channel: "bookings.booking",
    menu: "Rezervasyonlar",
    headers: [
      "Misafir",
      "Telefon",
      "Giriş tarihi",
      "Çıkış tarihi",
      "Oda tipi",
      "Kişi",
      "Tutar",
    ],
    row: [
      "Ece Karaca",
      "0532 610 44 18",
      day("2030-03-05"),
      day("2030-03-08"),
      "Standart",
      "2",
      amount(9000.5),
    ],
    seen: "Ece Karaca",
    kept: { arrival_on: "2030-03-05", nights: 3, total: 900_050 },
  },
];

/** The row as a CSV file has it. */
const typedRow = ({ row }: ImportFile): string[] =>
  row.map((cell) => (typeof cell === "string" ? cell : cell.text));
/** The row as an Excel sheet has it: real dates and numbers. */
const excelRow = ({ row }: ImportFile): (string | number | Date)[] =>
  row.map((cell) =>
    typeof cell === "string" ? cell : "at" in cell ? cell.at : cell.value
  );

export type { ImportFile };
export { excelRow, IMPORT_FILES, typedRow };
