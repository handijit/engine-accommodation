import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  TableCard,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  Button,
  ChipGroup,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import { numberCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import { ChoiceField, DayField, saveCell, WholeField } from "../kit";
import type { Contract } from "./contracts";

type Cell = {
  readonly roomType: string;
  /** Null: sold freely. */
  readonly rooms: number | null;
  readonly sold: number;
};
type Night = {
  readonly on: string;
  /** Behind today: what was kept on it stays as it was. */
  readonly isOver: boolean;
  readonly isReleased: boolean;
  readonly cells: readonly Cell[];
};
/** `agency.allotment.usage`. */
type Usage = {
  readonly types: readonly {
    readonly id: string;
    readonly name: string;
    readonly rooms: number;
  }[];
  readonly nights: readonly Night[];
};

const monthOf = (day: string): string => day.slice(0, 7);
/** The month some months away: `2027-01` moved by -1 is `2026-12`. */
const plusMonths = (month: string, count: number): string => {
  const [year, at] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, at - 1 + count, 1)).toISOString().slice(0, 7);
};
const daysIn = (month: string): number => {
  const [year, at] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, at, 0)).getUTCDate();
};
const monthText = (month: string): string =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("tr", {
    month: "long",
    timeZone: "UTC",
    year: "numeric",
  });

/** Kontenjan: how many rooms are the agency's on each night, and how many of them it sold. */
const Allotment = ({
  contract,
}: {
  readonly contract: Contract;
}): ReactElement => {
  const { call } = useEngine();
  const first = monthOf(contract.starts_on);
  const last = monthOf(contract.ends_on);
  const [month, setMonth] = useState(() => {
    const now = monthOf(todayIso());
    return now < first ? first : now > last ? last : now;
  });
  const [isWriting, setWriting] = useState(false);
  const load = useLoad(
    () =>
      call<Usage>("agency.allotment.usage", {
        contract: contract.id,
        from: `${month}-01`,
        days: daysIn(month),
      }),
    [contract.id, contract.version, month]
  );
  const types = load.data?.types ?? [];
  return (
    <>
      <TableCard
        title={`Kontenjan · ${monthText(month)}`}
        testId="allotment"
        toolbar={
          <>
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              disabled={month <= first}
              onClick={() => setMonth(plusMonths(month, -1))}
            >
              Önceki ay
            </Button>
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              disabled={month >= last}
              onClick={() => setMonth(plusMonths(month, 1))}
            >
              Sonraki ay
            </Button>
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              disabled={types.length === 0}
              onClick={() => setWriting(true)}
            >
              Kontenjan yaz
            </WriteButton>
          </>
        }
        footer="Satılan / ayrılan oda. Sayıyı hücresinde değiştirin; boş bırakılan gecede acenta, boş oda oldukça satar."
      >
        <DataTable<Night>
          label="Kontenjan"
          rows={load.data?.nights ?? []}
          getRowKey={(night) => night.on}
          isLoading={load.isLoading && load.data === null}
          error={load.error}
          emptyMessage={
            types.length === 0 && load.data !== null
              ? "Önce odaları yazın."
              : "Bu ayda kontratın gecesi yok."
          }
          hasViewportCap
          columns={[
            {
              key: "on",
              readOnly: "computed",
              label: "Gece",
              isAlwaysVisible: true,
              render: (night) => formatDay(night.on),
            },
            ...types.map(({ id, name }, index) => ({
              key: id,
              label: name,
              isNumeric: true,
              edit: numberCell<Night>({
                min: 0,
                canEdit: ({ isOver }) => !isOver,
                value: (night) => night.cells[index]?.rooms ?? null,
                onSave: (night, rooms) =>
                  saveCell(async () => {
                    await call("agency.allotment.setRange", {
                      contract: contract.id,
                      roomType: id,
                      from: night.on,
                      to: night.on,
                      rooms,
                    });
                    load.reload();
                  }),
              }),
              render: (night: Night) => {
                const { rooms = null, sold = 0 } = night.cells[index] ?? {};
                return rooms === null
                  ? sold === 0
                    ? "–"
                    : String(sold)
                  : `${String(sold)} / ${String(rooms)}`;
              },
            })),
            {
              key: "state",
              readOnly: "computed",
              label: "Satılmayan odalar",
              render: (night) =>
                night.cells.every(
                  ({ rooms, sold }) => rooms === null || rooms <= sold
                )
                  ? "–"
                  : contract.state !== "active"
                    ? "Kontrat yürürlükte değil"
                    : night.isReleased
                      ? "Genel satışta"
                      : "Acentaya ayrılı",
            },
          ]}
        />
      </TableCard>
      {isWriting && (
        <AllotmentDialog
          contract={contract}
          types={types}
          onClose={() => setWriting(false)}
          onSaved={() => {
            setWriting(false);
            load.reload();
          }}
        />
      )}
    </>
  );
};

/** Kontenjan yaz: the rooms of a type kept for the agency, on a range of nights at once. */
const AllotmentDialog = ({
  contract,
  types,
  onClose,
  onSaved,
}: {
  readonly contract: Contract;
  readonly types: Usage["types"];
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const save = useFormSave(["roomType", "from", "to", "rooms"]);
  const [initial] = useState(() => {
    const today = todayIso();
    return {
      roomType: types[0]?.id ?? null,
      from:
        contract.starts_on < today && today <= contract.ends_on
          ? today
          : contract.starts_on,
      to: contract.ends_on,
      isFree: false,
      rooms: null as number | null,
    };
  });
  const [form, setForm] = useState<{
    roomType: string | null;
    from: string | null;
    to: string | null;
    isFree: boolean;
    rooms: number | null;
  }>(initial);
  const change = (patch: Partial<typeof form>): void =>
    setForm((kept) => ({ ...kept, ...patch }));
  const count = types.find(({ id }) => id === form.roomType)?.rooms ?? 0;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Kontenjan yaz"
      description={`${contract.title}: ${formatDay(contract.starts_on)} – ${formatDay(contract.ends_on)} geceleri.`}
      submitLabel="Kontenjanı kaydet"
      isSubmitting={save.isSaving}
      isDirty={form !== initial}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const { nights } = await call<{ nights: number }>(
            "agency.allotment.setRange",
            {
              contract: contract.id,
              roomType: form.roomType,
              from: form.from,
              to: form.to,
              rooms: form.isFree ? null : form.rooms,
            }
          );
          toast.success(
            nights === 0
              ? "Kontenjan zaten böyleydi."
              : `${String(nights)} gecenin kontenjanı yazıldı.`
          );
        }, [
          ...(form.from === null
            ? [{ field: "from", message: "İlk geceyi seçin." }]
            : []),
          ...(form.to === null
            ? [{ field: "to", message: "Son geceyi seçin." }]
            : []),
          ...(!form.isFree && form.rooms === null
            ? [{ field: "rooms", message: "Oda sayısını yazın." }]
            : []),
        ]);
        if (isDone) onSaved();
      }}
      size="compact"
      testId="allotment-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <ChoiceField<string>
            label="Oda tipi"
            isRequired
            options={types.map(({ id, name, rooms }) => ({
              value: id,
              label: `${name} · ${String(rooms)} oda`,
            }))}
            value={form.roomType}
            error={save.fieldError("roomType")}
            onChange={(roomType) => change({ roomType })}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="İlk gece"
            value={form.from}
            error={save.fieldError("from")}
            onChange={(from) => change({ from })}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Son gece"
            value={form.to}
            error={save.fieldError("to")}
            onChange={(to) => change({ to })}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Satış">
            {({ id }) => (
              <ChipGroup<"free" | "kept">
                id={id}
                label="Satış"
                options={[
                  { value: "kept", label: "Oda ayır" },
                  { value: "free", label: "Ayırma, boş oldukça satsın" },
                ]}
                value={form.isFree ? "free" : "kept"}
                onChange={(next) => {
                  if (next !== null) change({ isFree: next === "free" });
                }}
              />
            )}
          </Field>
        </FormGridItem>
        {!form.isFree && (
          <FormGridItem span={12}>
            <WholeField
              label="Gecede kaç oda"
              isRequired
              value={form.rooms}
              suffix="oda"
              error={save.fieldError("rooms")}
              hint={`Bu tipten ${String(count)} odanız var. 0 yazarsanız acenta o gecelerde satmaz. ${contract.release_days === 0 ? "Satılmayanlar o gün" : `Satılmayanlar ${String(contract.release_days)} gün önce`} genel satışa döner.`}
              onChange={(rooms) => change({ rooms })}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export { Allotment };
