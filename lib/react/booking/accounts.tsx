import {
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  FOLIO_STATE_TONES,
  FOLIO_STATES,
} from "@handijitcom/engine-accommodation";
import { StatusBadge, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { labelIn, moneyText } from "../kit";
import { CollectFor } from "../money/collect";
import { PostDialog } from "../money/line-dialogs";
import type { AccountOfBooking } from "../money/types";
import type { Route } from "../routes";
import { OpenedTable, readOnlyAs } from "../parts/record-table";

/** Hesap: the booking's accounts, and what is done to its own without leaving the page. */
const BookingAccounts = ({
  booking,
  name,
  isOpen,
}: {
  readonly booking: string;
  readonly name: string;
  /** Something may still be written on it. */
  readonly isOpen: boolean;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [round, setRound] = useState(0);
  const [dialog, setDialog] = useState<"collect" | "post" | null>(null);
  const load = useLoad(
    () => call<readonly AccountOfBooking[]>("folio.ofBooking", { booking }),
    [booking, round]
  );
  const rows = load.data ?? [];
  const main = rows.find(({ isMain }) => isMain);
  const owed = Math.max(0, main?.left ?? 0);
  const canCollect =
    main === undefined
      ? isOpen
      : !main.is_closed && main.left + main.coming > 0;
  const verb = (main?.charged ?? 0) === 0 ? "Kapora al" : "Tahsil et";
  const changed = (): void => {
    setDialog(null);
    setRound((value) => value + 1);
  };
  return (
    <>
      <TableCard
        title="Hesaplar"
        testId="booking-accounts"
        toolbar={
          <span className="accommodation-row-actions">
            {canCollect && (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.SMALL}
                onClick={() => setDialog("collect")}
              >
                {verb}
              </WriteButton>
            )}
            {isOpen && main?.is_closed !== true && (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.SMALL}
                onClick={() => setDialog("post")}
              >
                Hesaba ekle
              </WriteButton>
            )}
          </span>
        }
      >
        <OpenedTable<AccountOfBooking>
          label="Hesaplar"
          rows={rows}
          getRowKey={(row) => row.id}
          emptyMessage={
            load.error ??
            "Hesap, ilk kaporada ya da ilk gecede kendiliğinden açılır."
          }
          onRowActivate={(row) =>
            navigation.navigate({ view: "account", id: row.id })
          }
          columns={readOnlyAs("computed", [
            {
              key: "title",
              label: "Hesap",
              isAlwaysVisible: true,
              render: (row) => row.title,
            },
            { key: "code", label: "No", render: (row) => row.code },
            {
              key: "state",
              label: "Durum",
              render: (row) => (
                <StatusBadge tone={FOLIO_STATE_TONES[row.state] ?? "neutral"}>
                  {labelIn(FOLIO_STATES, row.state) ?? ""}
                </StatusBadge>
              ),
            },
            {
              key: "charged",
              label: "Toplam",
              isMoney: true,
              render: (row) => moneyText(row.charged),
            },
            {
              key: "paid",
              label: "Ödenen",
              isMoney: true,
              render: (row) => moneyText(row.paid),
            },
            {
              key: "coming",
              label: "Gelecek geceler",
              isMoney: true,
              render: (row) => moneyText(row.coming),
            },
            {
              key: "left",
              label: "Kalan",
              isMoney: true,
              isAlwaysVisible: true,
              render: (row) => moneyText(row.left),
            },
          ])}
        />
      </TableCard>
      {dialog === "collect" && (
        <CollectFor
          to={main === undefined ? { booking } : { folio: main.id }}
          name={name}
          suggested={owed}
          verb={verb}
          onClose={() => setDialog(null)}
          onCollected={changed}
        />
      )}
      {dialog === "post" && (
        <PostDialog
          to={{ booking }}
          name={name}
          onClose={() => setDialog(null)}
          onSaved={changed}
        />
      )}
    </>
  );
};

export { BookingAccounts };
