import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  ContentCard,
  Page,
  PatternState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  DataTable,
  FormGrid,
  FormGridItem,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { DayField, plusDays } from "../kit";
import { readOnlyAs } from "../parts/record-table";

/** `channels.closeList`: a type and the nights nothing of it is left. */
type ClosedType = {
  readonly id: string;
  readonly name: string;
  readonly closed: readonly { readonly from: string; readonly to: string }[];
};

/** How far the page looks ahead when it opens. */
const FIRST_DAYS = 30;

const rangeText = ({ from, to }: ClosedType["closed"][number]): string =>
  from === to ? formatDay(from) : `${formatDay(from)} – ${formatDay(to)}`;

/** Kanallarda kapatılacak geceler: what to close by hand on the sites, so no room is sold twice. */
const ChannelClosePage = (): ReactElement => {
  const { call, saveFile, term } = useEngine();
  const [from, setFrom] = useState<string | null>(todayIso());
  const [to, setTo] = useState<string | null>(plusDays(todayIso(), FIRST_DAYS));
  const load = useLoad(
    async () =>
      from === null || to === null
        ? []
        : await call<readonly ClosedType[]>("channels.closeList", { from, to }),
    [from, to]
  );
  const rows = load.data ?? [];
  return (
    <Page
      title="Kanallarda kapatılacak geceler"
      layout="scroll"
      testId="channel-close"
    >
      <ContentCard title="Dolu geceler">
        <p>
          Bu gecelerde boş oda kalmadı. Aynı odanın iki kez satılmaması için
          kanalın kendi sayfasında satışa kapatın ya da takvim dosyasını kanala
          yükleyin.
        </p>
        <FormGrid>
          <FormGridItem span={6}>
            <DayField label="İlk gece" value={from} onChange={setFrom} />
          </FormGridItem>
          <FormGridItem span={6}>
            <DayField label="Son gece" value={to} onChange={setTo} />
          </FormGridItem>
        </FormGrid>
        <PatternState
          isLoading={load.data === null && load.error === null}
          error={load.error}
          onRetry={load.reload}
          isEmpty={rows.length === 0}
          empty={{
            title: `Satışta ${term("room").toLocaleLowerCase("tr")} yok.`,
          }}
        >
          <DataTable<ClosedType>
            label="Dolu geceler"
            rows={rows}
            getRowKey={(row) => row.id}
            columns={readOnlyAs("computed", [
              {
                key: "name",
                label: term("roomType"),
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              {
                key: "closed",
                label: "Kapatılacak geceler",
                isAlwaysVisible: true,
                render: (row) =>
                  row.closed.length === 0
                    ? "Yok"
                    : row.closed.map(rangeText).join(", "),
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                isPrintHidden: true,
                render: (row) => (
                  <WriteButton
                    isWrite={false}
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.XSMALL}
                    aria-label={`${row.name}: takvim dosyası`}
                    onClick={() =>
                      saveFile({
                        channel: "channels.ics.export",
                        input: { roomType: row.id },
                        title: "Takvim dosyasını kaydedin",
                      })
                    }
                  >
                    Takvim dosyası
                  </WriteButton>
                ),
              },
            ])}
          />
        </PatternState>
        <p>
          Takvim dosyası (ICS) bugünden başlayarak bir yılın dolu gecelerini
          taşır; içinde misafir bilgisi yoktur.
        </p>
      </ContentCard>
    </Page>
  );
};

export { ChannelClosePage };
