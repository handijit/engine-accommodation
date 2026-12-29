import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  ContentCard,
  EditableGrid,
  LeaveQuestion,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { GridColumn } from "@handijitcom/app-kit/react";
import {
  readAll,
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type {
  BoardCode,
  Season,
  TariffLine,
} from "@handijitcom/engine-accommodation";
import {
  Alert,
  ChipGroup,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import { RaiseDialog } from "../dialogs/raise";
import { act, moneyText, plusDays } from "../kit";

type Revision = {
  readonly id: string;
  readonly version: number;
  readonly effectiveFrom: string;
  readonly lines: readonly TariffLine[];
};
/** `pricing.tariff.read`. */
type Tariff = {
  readonly current: Revision | null;
  readonly draft: Revision | null;
  readonly seasons: readonly Season[];
  readonly boards: readonly {
    readonly value: BoardCode;
    readonly label: string;
  }[];
  readonly history: readonly Revision[];
};
type RoomType = { readonly id: string; readonly name: string };

/** A line as it is typed: no price until one is written. */
type Row = Omit<TariffLine, "price"> & { readonly price: number | null };

const keyOf = ({ board, roomTypeId, season }: Row): string =>
  `${roomTypeId}~${board}~${season ?? ""}`;

/** Lira as it is typed ("1.250,50") in kuruş; empty: no price. */
const kurusOf = (text: string): number | null | undefined => {
  const plain = text.replace(/[\s.]|TL/g, "").replace(",", ".");
  if (plain === "") return null;
  return /^\d+(\.\d{1,2})?$/.test(plain)
    ? Math.round(Number(plain) * 100)
    : undefined;
};
const liraOf = (kurus: number | null): string =>
  kurus === null
    ? ""
    : (kurus / 100).toLocaleString("tr", { maximumFractionDigits: 2 });

/** Every type with every board in every season: what is written, and an empty line where nothing is. */
const gridOf = (
  lines: readonly TariffLine[],
  types: readonly RoomType[],
  boards: Tariff["boards"],
  seasons: readonly Season[]
): Row[] => {
  const known = new Map(lines.map((line) => [keyOf(line), line]));
  const drawn = types.flatMap(({ id }) =>
    boards.flatMap(({ value: board }) =>
      [null, ...seasons.map(({ code }) => code)].map((season): Row => {
        const empty: Row = {
          roomTypeId: id,
          board,
          season,
          price: null,
          weekend: null,
          single: null,
          extra: null,
          minNights: 1,
        };
        return known.get(keyOf(empty)) ?? empty;
      })
    )
  );
  // A line of a type, a board or a season out of use is not drawn, and not lost either.
  const keys = new Set(drawn.map(keyOf));
  return [...drawn, ...lines.filter((line) => !keys.has(keyOf(line)))];
};
/** A line with a price; a night of the usual number of people is what the others stand on. */
const isWritten = (row: Row): row is TariffLine => row.price !== null;
const isHalf = (row: Row): boolean =>
  row.price === null &&
  (row.weekend !== null || row.single !== null || row.extra !== null);

/** Whose list it is, when it is an agency contract's and not the house's own. */
type PricedContract = { readonly id: string; readonly startsOn: string };

/** The whole price list, written as a draft and put in force on a day. */
const PriceList = ({
  contract,
  onChanged,
}: {
  readonly contract?: PricedContract;
  /** The list was saved or put in force. */
  readonly onChanged?: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [round, setRound] = useState(0);
  const load = useLoad(async () => {
    const [tariff, types] = await Promise.all([
      call<Tariff>("pricing.tariff.read", { contract: contract?.id ?? null }),
      readAll<RoomType>(call, "rooms.room-type:list", {
        filters: { active: true },
      }),
    ]);
    return { round, tariff, types };
  }, [round]);
  return (
    <>
      {load.error !== null && <Alert tone="danger">{load.error}</Alert>}
      {load.data !== null && (
        <PriceForm
          // A list saved or put in force is read again into a form of its own, once it is there.
          key={load.data.round}
          tariff={load.data.tariff}
          types={load.data.types}
          contract={contract}
          onChanged={() => {
            setRound((value) => value + 1);
            onChanged?.();
          }}
        />
      )}
    </>
  );
};

const PriceForm = ({
  tariff: { boards, current, draft, seasons, history },
  types,
  contract,
  onChanged,
}: {
  readonly tariff: Tariff;
  readonly contract: PricedContract | undefined;
  readonly types: readonly RoomType[];
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const today = todayIso();
  const shown = draft ?? current;
  // Only what is typed is kept here: a room type or a season added in another tab has its line too.
  const [typed, setTyped] = useState<ReadonlyMap<string, Row>>(new Map());
  const read = gridOf(shown?.lines ?? [], types, boards, seasons);
  const readKeys = new Set(read.map(keyOf));
  const rows = [
    ...read.map((row) => typed.get(keyOf(row)) ?? row),
    ...[...typed.values()].filter((row) => !readKeys.has(keyOf(row))),
  ];
  const [from, setFrom] = useState(
    draft?.effectiveFrom ??
      (current === null
        ? // A contract's nights begin before or after today; its first list covers them all.
          (contract?.startsOn ?? today)
        : current.effectiveFrom >= today
          ? plusDays(current.effectiveFrom, 1)
          : today)
  );
  const [isDirty, setDirty] = useState(false);
  const [dialog, setDialog] = useState<"raise" | "discard" | null>(null);
  const save = useFormSave(["effectiveFrom"]);
  // One board at a time: every type and season with all of them is too long to read.
  const firstBoard = (lines: readonly TariffLine[]): BoardCode =>
    boards.find(({ value }) => lines.some((line) => line.board === value))
      ?.value ??
    boards[0]?.value ??
    "BB";
  const [first, setFirst] = useState(() => firstBoard(shown?.lines ?? []));
  const [board, setBoard] = useState(first);
  // The list opens with its first button: the board whose prices are shown stands first.
  const buttons = [...boards].sort(
    (a, b) => Number(b.value === first) - Number(a.value === first)
  );
  const drawn = rows.filter(
    (row) =>
      row.board === board &&
      types.some(({ id }) => id === row.roomTypeId) &&
      (row.season === null || seasons.some(({ code }) => code === row.season))
  );
  const nameOf = (line: Row): string =>
    types.find(({ id }) => id === line.roomTypeId)?.name ?? "";
  const seasonOf = (line: Row): string =>
    line.season === null
      ? seasons.length === 0
        ? "Her gün"
        : "Sezon dışı"
      : (seasons.find(({ code }) => code === line.season)?.name ?? line.season);

  const priceColumn = (
    key: string,
    label: string,
    read: (line: Row) => number | null
  ): GridColumn<Row> => ({
    key,
    label,
    width: "minmax(104px, 1fr)",
    align: "end",
    render: (line) => moneyText(read(line)) ?? "–",
    edit: {
      text: (line) => liraOf(read(line)),
      parse: (text) => {
        const value = kurusOf(text);
        return value === undefined
          ? { error: "Tutarı 1.250 ya da 1.250,50 gibi yazın." }
          : { value };
      },
    },
  });

  /** Saves the draft and answers it. */
  const write = (): Promise<Revision> =>
    call<Revision>("pricing.tariff.save", {
      contract: contract?.id ?? null,
      effectiveFrom: from,
      version: draft?.version ?? null,
      lines: rows.filter(isWritten),
    });
  const submit = async (isPublished: boolean): Promise<void> => {
    const half = rows.find(isHalf);
    if (half !== undefined) {
      setBoard(half.board);
      toast.error(
        `${nameOf(half)}, ${seasonOf(half)}: önce gece fiyatını yazın.`
      );
      return;
    }
    const isDone = await save.run(async () => {
      const kept = isDirty || draft === null ? await write() : draft;
      if (!isPublished) {
        toast.success("Taslak kaydedildi.", {
          description: "Yürürlüğe koyana kadar eski fiyatlar geçerlidir.",
        });
        return;
      }
      await call("pricing.tariff.publish", {
        revision: kept.id,
        version: kept.version,
      });
      toast.success(
        kept.effectiveFrom <= today
          ? "Yeni fiyatlar yürürlükte."
          : `Yeni fiyatlar ${formatDay(kept.effectiveFrom)} günü başlar.`
      );
    });
    if (isDone) {
      setDirty(false);
      onChanged();
    }
  };
  /** Begins a contract's list with the house's own prices. */
  const copyHouse = (): Promise<void> =>
    act(async () => {
      const own = await call<Tariff>("pricing.tariff.read");
      if (own.current === null) {
        toast.error("Genel fiyat listesi boş; önce Fiyatlar'dan yazın.");
        return;
      }
      setTyped(new Map(own.current.lines.map((line) => [keyOf(line), line])));
      const opened = firstBoard(own.current.lines);
      setFirst(opened);
      setBoard(opened);
      setDirty(true);
    });
  return (
    <>
      <LeaveQuestion isDirty={isDirty} />
      <Alert tone={draft === null ? "info" : "warning"}>
        {draft !== null
          ? "Bu bir taslak: yürürlüğe koyana kadar hesapta kullanılmaz."
          : current === null
            ? contract === undefined
              ? "Henüz fiyat yok. Fiyatları yazıp yürürlüğe koyun."
              : "Kontratın fiyatı yok. Fiyatları yazın ya da genel fiyatlardan başlayın, sonra yürürlüğe koyun."
            : `${formatDay(current.effectiveFrom)} gününden beri geçerli fiyatlar. Değiştirirseniz taslak olur.`}
      </Alert>
      {save.error !== null && <Alert tone="danger">{save.error}</Alert>}
      <TableCard
        title="Fiyat listesi"
        toolbar={
          <>
            {contract !== undefined && shown === null && !isDirty && (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={copyHouse}
              >
                Genel fiyatlardan başla
              </WriteButton>
            )}
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              disabled={isDirty || shown === null}
              title={isDirty ? "Önce yazdıklarınızı kaydedin." : undefined}
              onClick={() => setDialog("raise")}
            >
              Toplu değiştir
            </WriteButton>
            {draft !== null && (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() => setDialog("discard")}
              >
                Taslağı sil
              </WriteButton>
            )}
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              isLoading={save.isSaving}
              onClick={() => void submit(false)}
            >
              Taslağı kaydet
            </WriteButton>
            <WriteButton
              type="button"
              // On a contract's page the main button is the page's own.
              variant={
                contract === undefined ? UIVariant.PRIMARY : UIVariant.SECONDARY
              }
              isLoading={save.isSaving}
              onClick={() => void submit(true)}
            >
              Yürürlüğe koy
            </WriteButton>
          </>
        }
        testId="price-list"
      >
        {boards.length > 1 && (
          <div className="accommodation-grid-filter">
            <ChipGroup<BoardCode>
              label="Pansiyon tipi"
              options={buttons}
              value={board}
              onChange={(picked) => {
                if (picked !== null) setBoard(picked);
              }}
            />
          </div>
        )}
        <EditableGrid<Row>
          label="Fiyat listesi"
          rows={drawn}
          rowKey={keyOf}
          enterMoves="right"
          columns={[
            {
              key: "type",
              label: "Oda tipi",
              width: "minmax(140px, 1.4fr)",
              isRowHeader: true,
              render: nameOf,
            },
            {
              key: "season",
              label: "Sezon",
              width: "minmax(110px, 1fr)",
              render: seasonOf,
            },
            priceColumn("price", "Gece fiyatı", (line) => line.price),
            priceColumn("weekend", "Hafta sonu", (line) => line.weekend),
            priceColumn("single", "Tek kişi", (line) => line.single),
            priceColumn("extra", "Ek kişi", (line) => line.extra),
            {
              key: "minNights",
              label: "En az gece",
              width: "minmax(90px, 0.7fr)",
              align: "end",
              render: (line) => line.minNights,
              edit: {
                text: (line) => String(line.minNights),
                parse: (text) =>
                  /^\d{1,2}$/.test(text.trim()) &&
                  Number(text) >= 1 &&
                  Number(text) <= 60
                    ? { value: Number(text) }
                    : { error: "1 ile 60 arasında yazın." },
              },
            },
          ]}
          onChange={(changes) => {
            setDirty(true);
            setTyped((before) => {
              const next = new Map(before);
              for (const { columnKey, rowKey, value } of changes) {
                const line =
                  next.get(rowKey) ?? rows.find((row) => keyOf(row) === rowKey);
                if (line !== undefined)
                  next.set(rowKey, { ...line, [columnKey]: value });
              }
              return next;
            });
          }}
          empty={{
            title: "Önce odaları yazın.",
            description: "Odalar'dan oda tiplerini ve odaları ekleyin.",
          }}
          testId="price-grid"
        />
      </TableCard>
      <ContentCard title="Yürürlük">
        <FormGrid>
          <FormGridItem span={4}>
            <Field
              label="Geçerli olduğu ilk gün"
              hint="Fiyatlar KDV dahildir. Kesinleşmiş rezervasyonların tutarı değişmez."
              error={save.fieldError("effectiveFrom")}
            >
              {(props) => (
                <DateField
                  {...props}
                  value={from}
                  onChange={(event) => {
                    setDirty(true);
                    setFrom(event.target.value);
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        </FormGrid>
        {history.length > 1 && (
          <p>
            {`Önceki listeler: ${history
              .slice(1, 6)
              .map(({ effectiveFrom }) => formatDay(effectiveFrom))
              .join(", ")}`}
          </p>
        )}
      </ContentCard>
      {dialog === "raise" && (
        <RaiseDialog
          types={types}
          seasons={seasons}
          from={from}
          contract={contract?.id ?? null}
          onClose={() => setDialog(null)}
          onRaised={onChanged}
        />
      )}
      {dialog === "discard" && draft !== null && (
        <AskFirst
          title="Fiyat taslağı silinsin mi?"
          description="Yürürlükteki fiyatlar olduğu gibi kalır."
          confirmLabel="Taslağı sil"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await call("pricing.tariff.discard", {
              revision: draft.id,
              version: draft.version,
            });
            toast.success("Taslak silindi.");
            onChanged();
          }}
        />
      )}
    </>
  );
};

export { PriceList };
