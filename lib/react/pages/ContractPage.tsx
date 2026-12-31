import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  ContentCard,
  RecordPage,
  Reference,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { RecordAction } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { ACCOMMODATION_RECORD_TYPES } from "@handijitcom/engine-accommodation";
import {
  CONTRACT_STATE_TONES,
  CONTRACT_STATES,
} from "@handijitcom/engine-accommodation";
import type {
  ChildRate,
  EarlyBooking,
} from "@handijitcom/engine-accommodation";
import { Alert, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { bookingColumns, isBookingClosed } from "../booking/columns";
import { useBookingCells } from "../booking/discount";
import type { Booking } from "../booking/types";
import { AskFirst } from "../dialogs/confirm";
import { act, Fact, Facts, labelIn, useLanding, useOpen } from "../kit";
import { filesTab } from "../parts/files";
import { Related } from "../parts/related";
import type { Route } from "../routes";
import { Allotment } from "./contract-allotment";
import { ContractRules } from "./contract-rules";
import { ContractDialog, rateText } from "./contracts";
import type { Contract } from "./contracts";
import { PriceList } from "./price-list";

/** `agency.contract.detail`. */
type ContractDetail = {
  readonly contract: Contract;
  readonly childRates: readonly ChildRate[];
  readonly earlyBooking: readonly EarlyBooking[];
  readonly hasPrices: boolean;
  readonly isPriceDraft: boolean;
  readonly pricesFrom: string | null;
};

/** Acenta kontratı: what was agreed, its prices, the rooms kept for it and what it sold. */
const ContractPage = ({
  id,
  tab = "summary",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, has, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const open = useOpen();
  const [dialog, setDialog] = useState<"edit" | "end" | "remove" | null>(null);
  const [round, setRound] = useState(0);
  const load = useLoad(
    () => call<ContractDetail>("agency.contract.detail", { contract: id }),
    [id, round]
  );
  const detail = load.data;
  const row = detail?.contract ?? null;
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const show = (next: string): void =>
    navigation.replace({ view: "contract", id, tab: next });
  const activate = (): Promise<void> =>
    act(async () => {
      await call("agency.contract.activate", { contract: id });
      toast.success("Kontrat yürürlükte; rezervasyonda seçebilirsiniz.");
      changed();
    });
  const book = (): void => {
    const today = todayIso();
    const from = row === null || row.starts_on < today ? today : row.starts_on;
    navigation.navigate({
      view: "booking-new",
      start: { contract: id, arrivalOn: from },
    });
  };
  const nextStep =
    detail === null || row === null
      ? null
      : row.state === "draft"
        ? detail.hasPrices
          ? { label: "Kontratı yürürlüğe koy", onClick: activate }
          : tab === "prices"
            ? null
            : { label: "Fiyatları yaz", onClick: () => show("prices") }
        : row.state === "active"
          ? { label: "Yeni rezervasyon", onClick: book }
          : null;
  const write = (
    act: NonNullable<typeof dialog>,
    label: string
  ): RecordAction => ({
    id: act,
    label,
    isWrite: true,
    onSelect: () => setDialog(act),
  });
  return (
    <>
      <RecordPage
        title={row?.title ?? term("contract")}
        {...(row === null
          ? {}
          : {
              reference: row.code,
              status: {
                label: labelIn(CONTRACT_STATES, row.state) ?? "",
                tone: CONTRACT_STATE_TONES[row.state] ?? "neutral",
              },
              meta: [
                row.code,
                `${formatDay(row.starts_on)} – ${formatDay(row.ends_on)}`,
                rateText(row),
              ].join(" · "),
            })}
        back={{
          label: term("contract.plural"),
          onClick: () =>
            navigation.navigate({ view: "prices", tab: "contracts" }),
        }}
        {...(nextStep === null
          ? {}
          : { nextStep: { ...nextStep, isWrite: true } })}
        actions={
          row === null
            ? []
            : [
                write("edit", "Düzenle"),
                {
                  id: "print",
                  label: "Özeti yazdır",
                  onSelect: () =>
                    print({ output: "contract-summary", record: id }),
                },
                ...(row.state === "ended"
                  ? [
                      {
                        id: "again",
                        label: "Yeniden yürürlüğe koy",
                        isWrite: true,
                        onSelect: activate,
                      },
                    ]
                  : [write("end", "Sonlandır")]),
                { ...write("remove", "Sil"), isDanger: true },
              ]
        }
        activeTabId={tab}
        onTabChange={show}
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="contract"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              detail === null || row === null ? null : (
                <>
                  {row.state === "draft" && (
                    <Alert tone="info">
                      {detail.hasPrices
                        ? "Fiyatları hazır. Kontenjanı da yazdıysanız yürürlüğe koyun; o zaman rezervasyonda seçilir."
                        : "Önce fiyatlarını yazın. Kontrat yürürlüğe konunca rezervasyonda seçilir."}
                    </Alert>
                  )}
                  {row.state === "expired" && (
                    <Alert tone="warning">
                      {`Son gecesi ${formatDay(row.ends_on)} idi. Uzattıysanız Düzenle'den son geceyi değiştirin.`}
                    </Alert>
                  )}
                  <ContentCard title="Kontrat">
                    <Facts isOptional>
                      <Fact label="Acenta">
                        <Reference
                          text={row.agency}
                          onOpen={open("guest", row.account)}
                        />
                      </Fact>
                      <Fact label="İlk gece">{formatDay(row.starts_on)}</Fact>
                      <Fact label="Son gece">{formatDay(row.ends_on)}</Fact>
                      <Fact label="Fiyat türü">{rateText(row)}</Fact>
                      <Fact label="Fiyatları">
                        {detail.pricesFrom === null
                          ? detail.hasPrices
                            ? "İleri tarihli"
                            : null
                          : `${formatDay(detail.pricesFrom)} gününden beri`}
                      </Fact>
                      <Fact label="Kontenjanın bırakılması">
                        {row.release_days === 0
                          ? "Aynı gün"
                          : `${String(row.release_days)} gün önce`}
                      </Fact>
                    </Facts>
                  </ContentCard>
                </>
              ),
          },
          {
            id: "prices",
            label: "Fiyatlar",
            frame: "cards",
            content:
              row === null ? null : (
                <PriceList
                  contract={{ id, startsOn: row.starts_on }}
                  onChanged={() => setRound((value) => value + 1)}
                />
              ),
          },
          {
            id: "allotment",
            label: "Kontenjan",
            frame: "cards",
            content: row === null ? null : <Allotment contract={row} />,
          },
          {
            id: "rules",
            label: "Kurallar",
            frame: "cards",
            content:
              detail === null ? null : (
                <ContractRules
                  // Saved terms are a form of their own again.
                  key={detail.contract.version}
                  contract={detail.contract}
                  childRates={detail.childRates}
                  earlyBooking={detail.earlyBooking}
                  onSaved={changed}
                />
              ),
          },
          {
            id: "bookings",
            label: term("booking.plural"),
            frame: "cards",
            content: (
              <Related<Booking>
                title={term("booking.plural")}
                channel="bookings.booking"
                sort={{ field: "arrival_on", direction: "desc" }}
                filters={{ contract: [id] }}
                columns={bookingColumns()}
                isClosed={isBookingClosed}
                useCells={useBookingCells}
                noun="rezervasyon"
                empty="Bu kontratla rezervasyon yok."
                onOpen={(booking) =>
                  navigation.navigate({ view: "booking", id: booking.id })
                }
              />
            ),
          },
          ...(has("attachments")
            ? [filesTab(ACCOMMODATION_RECORD_TYPES.agencyContract, id)]
            : []),
        ]}
      />
      {row === null || dialog === null ? null : dialog === "edit" ? (
        <ContractDialog row={row} onClose={close} onSaved={changed} />
      ) : dialog === "end" ? (
        <AskFirst
          title="Kontrat sonlandırılsın mı?"
          description="Yeni rezervasyonda seçilmez, satılmayan kontenjanı genel satışa döner. Yapılmış rezervasyonlar olduğu gibi kalır."
          confirmLabel="Sonlandır"
          onClose={close}
          onConfirm={async () => {
            await call("agency.contract.end", { contract: id });
            toast.success("Kontrat sonlandırıldı.");
            changed();
          }}
        />
      ) : (
        <AskFirst
          title={`${row.title} silinsin mi?`}
          description="Fiyatları ve kontenjanıyla silinir. Rezervasyonu olan kontrat silinmez; sonlandırabilirsiniz."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={async () => {
            await call("agency.contract:remove", { id, version: row.version });
            toast.success("Kontrat silindi.");
            land({ view: "prices", tab: "contracts" }, "replace");
          }}
        />
      )}
    </>
  );
};

export { ContractPage };
