import { formatDay } from "@handijitcom/app-kit";
import {
  ContentCard,
  Wizard,
  useOnScreen,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  readAll,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  calendarSheet,
  CHANNEL_FIELDS,
  CHANNEL_ROW_KINDS,
  CLOSED_NIGHTS,
  omit,
  suggestColumns,
} from "@handijitcom/engine-accommodation";
import type {
  ChannelField,
  ChannelRowKind,
} from "@handijitcom/engine-accommodation";
import {
  Alert,
  ChipGroup,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  StatusBadge,
  TableCheckbox,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useHouse } from "../booking/house";
import { WhenRead } from "../booking/room-form";
import type { House } from "../booking/house";
import {
  ChoiceField,
  labelIn,
  LIST_LIMIT,
  moneyText,
  refusedFields,
  TextField,
  useLanding,
} from "../kit";
import type { Named } from "../kit";
import type { Tone } from "@handijitcom/engine-accommodation";
import { readOnlyAs } from "../parts/record-table";

type Cell = string | number | boolean | null;
type Sheet = {
  readonly fileName: string;
  readonly headers: readonly string[];
  readonly rows: readonly (readonly Cell[])[];
};
type Stay = {
  readonly arrivalOn: string;
  readonly departureOn: string;
  readonly rooms: string;
  readonly total: number | null;
};
/** `channels.import.preview`. */
type ListedRow = Stay & {
  readonly reference: string;
  readonly name: string;
  readonly kind: ChannelRowKind;
  readonly before: Stay | null;
  readonly why: string | null;
  readonly canPick: boolean;
};
type Preview = {
  readonly roomNames: readonly {
    readonly name: string;
    readonly roomType: string | null;
  }[];
  readonly rows: readonly ListedRow[];
};
type Taken = {
  readonly opened: number;
  readonly changed: number;
  readonly cancelled: number;
};

const KIND_TONES: Readonly<Record<ChannelRowKind, Tone>> = {
  new: "success",
  changed: "info",
  cancelled: "neutral",
  conflict: "danger",
  issue: "warning",
  same: "neutral",
  past: "neutral",
};
const NONE = "";
const NO_ROWS = "Dosyada satır yok; başka dosya seçin.";
const isRequired = (key: ChannelField): boolean =>
  CHANNEL_FIELDS.some((field) => field.key === key && field.required);

const stayText = (stay: Stay): string =>
  [
    `${formatDay(stay.arrivalOn)} – ${formatDay(stay.departureOn)}`,
    stay.rooms,
    // The amount and its currency stay on one line.
    moneyText(stay.total)?.replace(" ", "\u00A0"),
  ]
    .filter(Boolean)
    .join(" · ");
/** "3 yeni, 1 değişen" of what was taken. */
const takenText = ({ cancelled, changed, opened }: Taken): string =>
  (
    [
      [opened, "yeni"],
      [changed, "değişen"],
      [cancelled, "iptal"],
    ] as const
  )
    .filter(([count]) => count > 0)
    .map(([count, word]) => `${String(count)} ${word}`)
    .join(", ");

const ImportForm = ({
  channels,
  first,
  house,
  types,
}: {
  readonly channels: readonly Named[];
  readonly first: string | null;
  readonly house: House;
  readonly types: readonly Named[];
}): ReactElement => {
  const { call, client, term } = useEngine();
  const land = useLanding();
  const isHere = useOnScreen();
  const [index, setIndex] = useState(0);
  const [channel, setChannel] = useState(first);
  const [board, setBoard] = useState(
    (house.boards.find(({ value }) => value === "BB") ?? house.boards[0])
      ?.value ?? "BB"
  );
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [mapping, setMapping] = useState<
    Readonly<Partial<Record<ChannelField, number>>>
  >({});
  const [told, setTold] = useState<Readonly<Record<string, string>>>({});
  const [shown, setShown] = useState<ChannelRowKind | null>(null);
  const [picks, setPicks] = useState<Readonly<Record<string, boolean>>>({});
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const input = {
    channel,
    board,
    mapping,
    types: told,
    fileName: sheet?.fileName ?? "",
    rows: sheet?.rows ?? [],
  };
  const missing = CHANNEL_FIELDS.filter(
    ({ key, required }) => required && mapping[key] === undefined
  );
  const isReady =
    channel !== null && sheet !== null && missing.length === 0 && index > 0;
  const read = useLoad(
    async () =>
      isReady ? await call<Preview>("channels.import.preview", input) : null,
    [isReady, sheet, JSON.stringify({ channel, board, mapping, told })]
  );
  const preview = isReady ? read.data : null;
  const rows = preview?.rows ?? [];
  // Nights a calendar only calls full may be the house's own closing: they are taken when asked.
  const isPicked = ({ canPick, kind, name, reference }: ListedRow): boolean =>
    canPick &&
    (picks[reference] ?? (kind !== "conflict" && name !== CLOSED_NIGHTS));
  const picked = rows.filter(isPicked);
  const hasOverbooked = picked.some(({ kind }) => kind === "conflict");
  const take = (found: Sheet): void => {
    if (found.rows.length === 0) {
      setErrors({ file: NO_ROWS });
      return;
    }
    setSheet(found);
    setMapping(suggestColumns(found.headers));
    setPicks({});
    setErrors({});
  };
  const pickFile = async (): Promise<void> => {
    const {
      error,
      fileName,
      sheets: [found],
    } = await client.transfer.readSheet({ withTime: true });
    if (error !== null) {
      toast.error(error);
      return;
    }
    if (fileName === null) return;
    const [header = [], ...lines] = found?.rows ?? [];
    take({
      fileName,
      headers: header.map((cell) => (cell === null ? "" : String(cell))),
      rows: lines,
    });
  };
  const pickCalendar = async (): Promise<void> => {
    const { error, fileName, text } = await client.transfer.readText({
      extensions: ["ics"],
      title: "Takvim dosyasını seçin",
    });
    if (error !== null) {
      toast.error(error);
      return;
    }
    if (fileName === null || text === null) return;
    const calendar = calendarSheet(text, fileName);
    if (calendar === null)
      setErrors({ file: "Bu dosya bir takvim dosyası (ICS) değil." });
    else take({ fileName, ...calendar });
  };
  const check = (found: Readonly<Record<string, string>>): string | null => {
    setErrors(found);
    return Object.values(found)[0] ?? null;
  };
  const kindCounts = CHANNEL_ROW_KINDS.map(({ label, value }) => ({
    value,
    label,
    count: rows.filter(({ kind }) => kind === value).length,
  })).filter(({ count }) => count > 0);
  // What asks for nothing is only counted, until it is asked for.
  const listed = rows.filter(({ kind }) =>
    shown === null ? kind !== "same" && kind !== "past" : kind === shown
  );
  const finish = async (): Promise<void> => {
    try {
      const taken = await call<Taken>("channels.import.commit", {
        ...input,
        picked: picked.map(({ reference }) => reference),
        overbookReason: hasOverbooked ? reason : "",
      });
      toast.success(`Liste alındı: ${takenText(taken)}.`);
      land({ view: "bookings", tab: "confirmed" }, "replace");
    } catch (cause) {
      const refused = refusedFields(cause);
      if (refused?.["overbookReason"] === undefined || !isHere()) throw cause;
      setErrors(refused);
      read.reload();
    }
  };
  const steps = [
    {
      id: "file",
      label: "Liste",
      validate: () =>
        check({
          ...(channel === null ? { channel: "Kanalı seçin." } : {}),
          ...(sheet === null ? { file: "Listenin dosyasını seçin." } : {}),
        }),
      render: () => (
        <FormGrid>
          <FormGridItem span={12}>
            <Alert tone="info">
              Kanalın kendi sayfasından rezervasyon listesini Excel ya da CSV
              olarak indirin. Yalnız takvim dosyası (ICS) veriyorsa onu seçin;
              içinde misafirin adı ve tutar yazmaz, takvimden silinen
              rezervasyon da programda iptal edilmez. Program siteye bağlanmaz.
            </Alert>
          </FormGridItem>
          <FormGridItem span={6}>
            <ChoiceField<string>
              label="Kanal"
              isRequired
              options={channels.map(({ id, name }) => ({
                value: id,
                label: name,
              }))}
              value={channel}
              error={errors["channel"]}
              onChange={(next) => {
                setChannel(next);
                setPicks({});
                setErrors({});
              }}
            />
          </FormGridItem>
          {house.boards.length > 1 && (
            <FormGridItem span={6}>
              <ChoiceField<string>
                label="Pansiyon tipi"
                options={house.boards}
                value={board}
                hint="Yeni rezervasyonlar bununla yazılır; listede genelde bulunmaz."
                onChange={setBoard}
              />
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <Field label="Dosya" isRequired error={errors["file"]}>
              {({ id }) => (
                <span className="accommodation-row-actions">
                  <WriteButton
                    isWrite={false}
                    id={id}
                    type="button"
                    variant={UIVariant.SECONDARY}
                    // The field's label would hide the button's own words from a screen reader.
                    aria-label={
                      sheet === null ? "Dosya seç" : "Başka dosya seç"
                    }
                    onClick={() => pickFile()}
                  >
                    {sheet === null ? "Dosya seç" : "Başka dosya seç"}
                  </WriteButton>
                  <WriteButton
                    isWrite={false}
                    type="button"
                    variant={UIVariant.SECONDARY}
                    onClick={() => pickCalendar()}
                  >
                    Takvim dosyası seç
                  </WriteButton>
                  {sheet !== null && (
                    <span>{`${sheet.fileName}, ${String(sheet.rows.length)} satır`}</span>
                  )}
                </span>
              )}
            </Field>
          </FormGridItem>
        </FormGrid>
      ),
    },
    {
      id: "columns",
      label: "Eşleştirme",
      validate: () =>
        check(
          Object.fromEntries(
            missing.map(({ key, label }) => [
              `mapping.${key}`,
              `“${label}” sütununu seçin.`,
            ])
          )
        ) ??
        read.error ??
        (preview === null ? "Liste okunuyor; birazdan yeniden deneyin." : null),
      render: () => (
        <>
          {(preview?.roomNames.length ?? 0) > 0 && (
            <ContentCard title="Odalar">
              <p>
                Kanaldaki oda adının sizdeki karşılığı. Bir kez seçmeniz yeter;
                sonraki listelerde hazır gelir.
              </p>
              <FormGrid>
                {preview?.roomNames.map(({ name, roomType }) => (
                  <FormGridItem key={name} span={6}>
                    <ChoiceField<string>
                      label={name === "" ? "Oda tipi yazmayan satırlar" : name}
                      options={types.map(({ id, name: own }) => ({
                        value: id,
                        label: own,
                      }))}
                      value={told[name] ?? roomType}
                      onChange={(type) =>
                        setTold((kept) => ({ ...kept, [name]: type }))
                      }
                    />
                  </FormGridItem>
                ))}
              </FormGrid>
            </ContentCard>
          )}
          <ContentCard title="Sütunlar">
            {missing.length > 0 && (
              <Alert tone="warning">
                Bazı sütunlar tanınmadı; dosyadaki karşılıklarını seçin.
              </Alert>
            )}
            <FormGrid>
              {CHANNEL_FIELDS.map(({ key, label }) => (
                <FormGridItem key={key} span={4}>
                  <ChoiceField<string>
                    label={label}
                    isRequired={isRequired(key)}
                    options={[
                      { value: NONE, label: "Listede yok" },
                      ...(sheet?.headers ?? []).map((header, column) => ({
                        value: String(column),
                        label:
                          header === ""
                            ? `${String(column + 1)}. sütun`
                            : header,
                      })),
                    ]}
                    value={String(mapping[key] ?? NONE)}
                    error={errors[`mapping.${key}`]}
                    onChange={(column) => {
                      setErrors({});
                      setMapping((kept) => {
                        const others = omit(kept, key);
                        return column === NONE
                          ? others
                          : { ...others, [key]: Number(column) };
                      });
                    }}
                  />
                </FormGridItem>
              ))}
            </FormGrid>
          </ContentCard>
        </>
      ),
    },
    {
      id: "rows",
      label: "Rezervasyonlar",
      validate: () =>
        picked.length === 0
          ? "Alınacak rezervasyon seçilmedi."
          : check(
              hasOverbooked && reason.trim().length < 3
                ? { overbookReason: "Nedenini yazın." }
                : {}
            ),
      render: () => (
        <>
          {read.error !== null && <Alert tone="danger">{read.error}</Alert>}
          <ChipGroup<ChannelRowKind>
            label="Göster"
            options={kindCounts.map(({ count, label, value }) => ({
              value,
              label: `${label} (${String(count)})`,
            }))}
            value={shown}
            onChange={setShown}
          />
          {hasOverbooked && (
            <TextField
              label="Dolu gecede satma nedeni"
              isRequired
              hint="Seçtiğiniz çakışan rezervasyonlar fazla satış olarak yazılır."
              value={reason}
              error={errors["overbookReason"]}
              onChange={(value) => {
                setReason(value);
                setErrors({});
              }}
            />
          )}
          {listed.length === 0 ? (
            <Alert tone="success">
              Bu listede alınacak yeni ya da değişen rezervasyon yok.
            </Alert>
          ) : (
            <DataTable<ListedRow>
              label="Listedeki rezervasyonlar"
              rows={listed.slice(0, LIST_LIMIT)}
              getRowKey={(row) => row.reference}
              hasViewportCap
              columns={readOnlyAs("log", [
                {
                  key: "picked",
                  title: "Seçim",
                  isAlwaysVisible: true,
                  label: "",
                  render: (row) => (
                    <TableCheckbox
                      label={`${row.name}: al`}
                      checked={isPicked(row)}
                      disabled={!row.canPick}
                      onChange={(event) => {
                        const isOn = event.target.checked;
                        setPicks((kept) => ({
                          ...kept,
                          [row.reference]: isOn,
                        }));
                      }}
                    />
                  ),
                },
                {
                  key: "kind",
                  label: "Durum",
                  isAlwaysVisible: true,
                  render: (row) => (
                    <StatusBadge tone={KIND_TONES[row.kind]}>
                      {labelIn(CHANNEL_ROW_KINDS, row.kind) ?? ""}
                    </StatusBadge>
                  ),
                },
                {
                  key: "name",
                  label: term("guest"),
                  isAlwaysVisible: true,
                  render: (row) => row.name,
                },
                {
                  key: "reference",
                  label: "Kanaldaki no",
                  render: (row) => row.reference,
                },
                {
                  key: "stay",
                  label: "Listede",
                  isAlwaysVisible: true,
                  render: (row) => (row.arrivalOn === "" ? "–" : stayText(row)),
                },
                {
                  key: "why",
                  label: "Açıklama",
                  isAlwaysVisible: true,
                  render: (row) =>
                    row.before === null
                      ? (row.why ?? "–")
                      : `Şimdi: ${stayText(row.before)}`,
                },
              ])}
            />
          )}
          {listed.length > LIST_LIMIT && (
            <p>{`İlk ${String(LIST_LIMIT)} rezervasyon gösteriliyor; işaretli olanların hepsi alınır.`}</p>
          )}
        </>
      ),
    },
  ];
  return (
    <Wizard
      title="Kanal listesi al"
      steps={steps}
      stepIndex={index}
      onStepChange={setIndex}
      finishLabel={
        picked.length === 0
          ? "Seçilenleri al"
          : `${String(picked.length)} rezervasyonu al`
      }
      isDirty={sheet !== null}
      onFinish={finish}
      onCancel={() => land({ view: "bookings", tab: "channels" })}
      testId="channel-import"
    />
  );
};

/** Kanal listesi al: a site's list, what it changes here, and the bookings the user takes. */
const ChannelImportPage = ({
  channel = null,
}: {
  readonly channel?: string | null;
}): ReactElement => {
  const { call } = useEngine();
  const house = useHouse();
  const load = useLoad(async () => {
    const [channels, types] = await Promise.all([
      readAll<Named>(call, "channels.channel:list", {
        filters: { active: true },
      }),
      readAll<Named>(call, "rooms.room-type:list", {
        filters: { active: true },
      }),
    ]);
    return { channels, types };
  }, []);
  return (
    <WhenRead isReady={house !== null && load.data !== null} error={load.error}>
      {house !== null && load.data !== null && (
        <ImportForm
          channels={load.data.channels}
          types={load.data.types}
          first={
            channel ??
            (load.data.channels.length === 1
              ? (load.data.channels[0]?.id ?? null)
              : null)
          }
          house={house}
        />
      )}
    </WhenRead>
  );
};

export { ChannelImportPage };
