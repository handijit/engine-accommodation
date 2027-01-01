import { formatDateTime, formatDay, todayIso } from "@handijitcom/app-kit";
import {
  ContentCard,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  useTabTitle,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { RecordAction } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  DISCOUNT_SOURCE,
  FOLIO_KINDS,
  FOLIO_LINE_KINDS,
  FOLIO_STATE_TONES,
  FOLIO_STATES,
  leftLabel,
} from "@handijitcom/engine-accommodation";
import {
  Alert,
  DataTable,
  RecordLink,
  StatusBadge,
  TableCheckbox,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import {
  act,
  dayText,
  Fact,
  Facts,
  labelIn,
  moneyText,
  useLanding,
  useOpen,
  MoneyLine,
} from "../kit";
import type { Route } from "../routes";
import { CollectFor } from "./collect";
import {
  CloseDialog,
  CorrectDialog,
  DiscountDialog,
  PostDialog,
  RefundDialog,
  RouteDialog,
  SplitDialog,
  TransferDialog,
} from "./line-dialogs";
import { PaymentDialog } from "./payment";
import type { AccountDetail, AccountLine } from "./types";
import { readOnlyAs } from "../parts/record-table";

type Dialog =
  | {
      readonly kind:
        | "close"
        | "collect"
        | "discount"
        | "post"
        | "refund"
        | "reopen"
        | "route";
    }
  | {
      readonly kind: "split" | "transfer";
      readonly lines: readonly AccountLine[];
    }
  | { readonly kind: "correct"; readonly line: AccountLine }
  | { readonly kind: "payment"; readonly movement: string };

/** The day a company has to pay in when nothing else is written. */
const DUE_DAYS = "folio.companyDueDays";
/** What moves with the line it is of, never by itself. */
const isMovable = ({ about, isStanding }: AccountLine): boolean =>
  isStanding && (about === "room" || about === "extra" || about === "fee");
const isCorrectable = ({ about, isStanding, ...line }: AccountLine): boolean =>
  isStanding &&
  about !== "money" &&
  about !== "lodging_tax" &&
  // The whole booking's: it changes on the booking's page.
  line.source_type !== DISCOUNT_SOURCE;

/** Money taken or given back: put right by taking its receipt back. */
const isMoney = (
  line: AccountLine
): line is AccountLine & { readonly source_id: string } =>
  line.isStanding && line.about === "money" && line.source_id !== null;

/** Hesap: what was written, what was paid, and what is left of it. */
const AccountPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const open = useOpen();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [round, setRound] = useState(0);
  const load = useLoad(async () => {
    const [detail, settings] = await Promise.all([
      call<AccountDetail>("folio.detail", { folio: id }),
      call<Record<string, { value: unknown } | undefined>>(
        "core.settings.get",
        { keys: [DUE_DAYS] }
      ),
    ]);
    return { detail, dueDays: Number(settings[DUE_DAYS]?.value ?? 30) };
  }, [id, round]);
  const detail = load.data?.detail ?? null;
  const row = detail?.folio ?? null;
  useTabTitle(row === null ? null : `${row.title} · ${row.code}`);
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const standing = (detail?.lines ?? []).filter(({ isStanding }) => isStanding);
  const [invoice] = detail?.invoices ?? [];
  const toInvoice = (to: string): void => land({ view: "invoice", id: to });
  const draft = (): Promise<void> =>
    act(async () => {
      const { id: made } = await call<{ id: string }>("billing.invoice.draft", {
        folio: id,
      });
      toInvoice(made);
    });
  const ask =
    (
      kind:
        | "close"
        | "collect"
        | "discount"
        | "post"
        | "refund"
        | "reopen"
        | "route"
    ) =>
    (): void =>
      setDialog({ kind });
  const write = (
    kind: Parameters<typeof ask>[0],
    label: string
  ): RecordAction => ({ id: kind, label, isWrite: true, onSelect: ask(kind) });

  /** The one thing that comes next, by where the account stands. */
  const nextStep = (): {
    label: string;
    onClick: () => void | Promise<void>;
    isWrite: boolean;
  } | null => {
    if (row === null || detail === null) return null;
    if (row.left > 0 && (row.folio_kind === "guest" || row.is_closed))
      return { label: "Tahsil et", onClick: ask("collect"), isWrite: true };
    if (row.is_closed)
      return invoice === undefined
        ? row.charged > 0
          ? { label: "Fatura hazırla", onClick: draft, isWrite: true }
          : null
        : {
            label: "Faturayı aç",
            onClick: () => toInvoice(invoice.id),
            isWrite: false,
          };
    if (row.left < 0 && detail.coming === 0)
      return { label: "İade et", onClick: ask("refund"), isWrite: true };
    if (detail.coming === 0)
      return { label: "Kapat ve fatura", onClick: ask("close"), isWrite: true };
    return { label: "Kapora al", onClick: ask("collect"), isWrite: true };
  };
  const next = nextStep();
  const canCollect =
    row !== null &&
    detail !== null &&
    row.left + detail.coming > 0 &&
    next?.label !== "Tahsil et" &&
    next?.label !== "Kapora al";
  return (
    <>
      <RecordPage
        title={row?.title ?? term("folio")}
        {...(row === null
          ? {}
          : {
              reference: row.code,
              status: {
                label: labelIn(FOLIO_STATES, row.state) ?? "",
                tone: FOLIO_STATE_TONES[row.state] ?? "neutral",
              },
              meta: (
                <>
                  {[
                    row.code,
                    labelIn(FOLIO_KINDS, row.folio_kind),
                    row.booking_code,
                    row.rooms === null ? null : `Oda ${row.rooms}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  {" · "}
                  <MoneyLine
                    amount={row.charged}
                    paid={row.paid}
                    left={row.left}
                  />
                </>
              ),
            })}
        back={{
          label: "Hesaplar ve kasa",
          onClick: () => navigation.navigate({ view: "accounts" }),
        }}
        {...(next === null ? {} : { nextStep: next })}
        actions={
          row === null
            ? []
            : [
                ...(row.is_closed ? [] : [write("post", "Hesaba ekle")]),
                ...(canCollect ? [write("collect", "Tahsil et")] : []),
                ...(row.left < 0 && next?.label !== "İade et"
                  ? [write("refund", "İade et")]
                  : []),
                {
                  id: "print",
                  label: "Dökümü yazdır",
                  onSelect: () =>
                    print({ output: "folio-statement", record: id }),
                },
                ...(row.is_closed
                  ? [
                      ...(invoice === undefined &&
                      row.charged > 0 &&
                      next?.label !== "Fatura hazırla"
                        ? [
                            {
                              id: "draft",
                              label: "Fatura hazırla",
                              isWrite: true,
                              onSelect: draft,
                            },
                          ]
                        : []),
                      ...(detail?.canReopen === true
                        ? [write("reopen", "Hesabı yeniden aç")]
                        : []),
                    ]
                  : [
                      ...(standing.some(
                        ({ about }) => about === "room" || about === "extra"
                      )
                        ? [write("discount", "İndirim yap")]
                        : []),
                      write("route", "Kim ödeyecek"),
                      ...(next?.label === "Kapat ve fatura"
                        ? []
                        : [write("close", "Kapat ve fatura")]),
                    ]),
              ]
        }
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="account"
        tabs={[
          {
            id: "lines",
            label: term("folio"),
            frame: "cards",
            content:
              row === null || detail === null ? null : (
                <>
                  {detail.previous > 0 && (
                    <Alert tone="info">
                      {`${row.party_name}: öbür hesaplarında ${moneyText(detail.previous) ?? ""} borcu var.`}
                    </Alert>
                  )}
                  <ContentCard title="Durum">
                    <Facts>
                      <Fact label="Toplam">{moneyText(row.charged)}</Fact>
                      <Fact label="Ödenen">{moneyText(row.paid)}</Fact>
                      <Fact label={leftLabel(row.left, detail.coming)}>
                        {moneyText(Math.abs(row.left))}
                      </Fact>
                      {detail.coming > 0 && (
                        <Fact label="Gelecek geceler">
                          {moneyText(detail.coming)}
                        </Fact>
                      )}
                      {row.due_on !== null && (
                        <Fact label="Ödeme tarihi">{dayText(row.due_on)}</Fact>
                      )}
                      <Fact label="Kim ödüyor">
                        <Reference
                          text={row.party_name}
                          onOpen={open("guest", row.guest)}
                        />
                      </Fact>
                      <Fact label={term("booking")}>
                        <Reference
                          text={row.booking_code}
                          onOpen={open("booking", row.booking)}
                        />
                      </Fact>
                      {detail.invoices.map((one) => (
                        <Fact key={one.id} label="Fatura">
                          <Reference
                            text={one.number ?? "Taslak"}
                            onOpen={open("invoice", one.id)}
                          />
                        </Fact>
                      ))}
                      {detail.siblings.map((one) => (
                        <Fact key={one.id} label="Aynı rezervasyonun hesabı">
                          <Reference
                            text={`${one.title} · ${one.code}`}
                            onOpen={open("account", one.id)}
                          />
                        </Fact>
                      ))}
                    </Facts>
                  </ContentCard>
                  <LinesCard
                    lines={detail.lines}
                    isClosed={row.is_closed}
                    onDialog={setDialog}
                  />
                </>
              ),
          },
        ]}
      />
      {row === null ||
      detail === null ||
      dialog === null ? null : dialog.kind === "collect" ? (
        <CollectFor
          to={{ folio: id }}
          name={row.title}
          suggested={Math.max(0, row.left)}
          verb={row.charged === 0 ? "Kapora al" : "Tahsil et"}
          onClose={close}
          onCollected={changed}
        />
      ) : dialog.kind === "post" ? (
        <PostDialog
          to={{ folio: id }}
          name={row.title}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "refund" ? (
        <RefundDialog account={row} onClose={close} onSaved={changed} />
      ) : dialog.kind === "discount" ? (
        <DiscountDialog
          account={row}
          lines={standing}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "route" ? (
        <RouteDialog
          booking={row.booking}
          routes={detail.routes}
          payer={row.isMain ? row.party_name : "rezervasyonu yapan"}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "close" ? (
        <CloseDialog
          account={row}
          today={todayIso()}
          dueDays={load.data?.dueDays ?? 30}
          onClose={close}
          onClosed={(made) => {
            changed();
            if (made !== null) toInvoice(made);
          }}
        />
      ) : dialog.kind === "reopen" ? (
        <AskFirst
          title="Hesap yeniden açılsın mı?"
          description="Kesilmemiş fatura taslağı silinir; hesaba yeniden hareket yazılır."
          confirmLabel="Yeniden aç"
          isDanger={false}
          onClose={close}
          onConfirm={async () => {
            await call("folio.reopen", { folio: id });
            toast.success("Hesap açıldı.");
            changed();
          }}
        />
      ) : dialog.kind === "transfer" ? (
        <TransferDialog
          account={row}
          lines={dialog.lines}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "split" ? (
        <SplitDialog
          account={row}
          lines={dialog.lines}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "correct" ? (
        <CorrectDialog line={dialog.line} onClose={close} onSaved={changed} />
      ) : dialog.kind === "payment" ? (
        <PaymentDialog
          movement={dialog.movement}
          onClose={close}
          onChanged={changed}
        />
      ) : null}
    </>
  );
};

/** What a line says; the money's opens the payment. */
const LineName = ({
  line,
  onPayment,
}: {
  readonly line: AccountLine;
  readonly onPayment: (movement: string) => void;
}): ReactElement => {
  const text =
    line.qty === 10_000
      ? line.description
      : `${line.description} × ${(line.qty / 10_000).toLocaleString("tr")}`;
  const { about, source_id: movement } = line;
  return about === "money" && movement !== null ? (
    <RecordLink onOpen={() => onPayment(movement)}>{text}</RecordLink>
  ) : (
    <>{text}</>
  );
};

/** The account's lines by their days; those that moved or were taken back stay, said so. */
const LinesCard = ({
  lines,
  isClosed,
  onDialog,
}: {
  readonly lines: readonly AccountLine[];
  readonly isClosed: boolean;
  readonly onDialog: (dialog: Dialog) => void;
}): ReactElement => {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [isAll, setAll] = useState(false);
  const chosen = lines.filter((line) => isMovable(line) && picked.has(line.id));
  const gone = lines.filter(({ isStanding }) => !isStanding).length;
  const canMove = !isClosed && lines.some(isMovable);
  return (
    <TableCard
      title="Hesap hareketleri"
      testId="account-lines"
      {...(gone === 0
        ? {}
        : {
            toolbar: (
              <WriteButton
                type="button"
                isWrite={false}
                variant={UIVariant.SECONDARY}
                size={UISize.SMALL}
                onClick={() => setAll(!isAll)}
              >
                {isAll ? "Geri alınanları gizle" : "Geri alınanları göster"}
              </WriteButton>
            ),
          })}
    >
      <DataTable<AccountLine>
        label="Hesap hareketleri"
        rows={isAll ? lines : lines.filter(({ isStanding }) => isStanding)}
        getRowKey={(line) => line.id}
        emptyMessage="Hesaba henüz bir şey yazılmadı; geceler geçtikçe kendiliğinden yazılır."
        onRowActivate={(line) => {
          if (line.about === "money" && line.source_id !== null)
            onDialog({ kind: "payment", movement: line.source_id });
        }}
        {...(chosen.length === 0
          ? {}
          : {
              bulkBar: (
                <span className="accommodation-row-actions">
                  <span>{`${String(chosen.length)} seçili`}</span>
                  {(
                    [
                      ["transfer", "Taşı"],
                      ["split", "Böl"],
                    ] as const
                  ).map(([kind, label]) => (
                    <WriteButton
                      key={kind}
                      type="button"
                      variant={UIVariant.SECONDARY}
                      size={UISize.SMALL}
                      onClick={() => onDialog({ kind, lines: chosen })}
                    >
                      {label}
                    </WriteButton>
                  ))}
                </span>
              ),
            })}
        columns={readOnlyAs("final", [
          ...(canMove
            ? [
                {
                  key: "picked",
                  srLabel: "Seçim",
                  isAlwaysVisible: true,
                  isPrintHidden: true,
                  render: (line: AccountLine) =>
                    isMovable(line) ? (
                      <TableCheckbox
                        label={`Seç: ${line.description}`}
                        checked={picked.has(line.id)}
                        onChange={(event) => {
                          const next = new Set(picked);
                          if (event.target.checked) next.add(line.id);
                          else next.delete(line.id);
                          setPicked(next);
                        }}
                      />
                    ) : null,
                },
              ]
            : []),
          {
            key: "date",
            label: "Tarih",
            render: (line) => formatDay(line.business_date),
          },
          {
            // A long text takes a second line: the amounts after it stay in sight at 1280 pixels.
            key: "description",
            isWrapped: true,
            label: "Açıklama",
            isAlwaysVisible: true,
            render: (line) => (
              <>
                <LineName
                  line={line}
                  onPayment={(movement) =>
                    onDialog({ kind: "payment", movement })
                  }
                />
                {line.about === "extra" &&
                  todayIso(new Date(line.created_at)) !==
                    line.business_date && (
                    <small>{` · ${formatDateTime(line.created_at)} yazıldı`}</small>
                  )}
                {line.reason === "" ? null : (
                  <small>{` · ${line.reason}`}</small>
                )}
              </>
            ),
          },
          {
            key: "kind",
            label: "Tür",
            render: (line) =>
              line.isStanding ? (
                (FOLIO_LINE_KINDS[line.kind] ?? "–")
              ) : (
                <StatusBadge tone="neutral">
                  {line.kind === "transfer_out" ? "Taşındı" : "Geri alındı"}
                </StatusBadge>
              ),
          },
          {
            key: "charge",
            label: "Tutar",
            isMoney: true,
            render: (line) =>
              line.about === "money" ? "" : moneyText(line.amount),
          },
          {
            key: "paid",
            label: "Ödenen",
            isMoney: true,
            render: (line) =>
              line.about === "money" ? moneyText(-line.amount) : "",
          },
          ...(isClosed && !lines.some(isMoney)
            ? []
            : [
                {
                  key: "actions",
                  srLabel: "İşlemler",
                  isAlwaysVisible: true,
                  isPrintHidden: true,
                  render: (line: AccountLine) =>
                    isMoney(line) || (!isClosed && isCorrectable(line)) ? (
                      <WriteButton
                        type="button"
                        variant={UIVariant.SECONDARY}
                        size={UISize.XSMALL}
                        aria-label={`${line.description}: Düzelt`}
                        onClick={() =>
                          onDialog(
                            isMoney(line)
                              ? { kind: "payment", movement: line.source_id }
                              : { kind: "correct", line }
                          )
                        }
                      >
                        Düzelt
                      </WriteButton>
                    ) : null,
                },
              ]),
        ])}
      />
    </TableCard>
  );
};

export { AccountPage };
