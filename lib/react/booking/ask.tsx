import { formatMoney } from "@handijitcom/app-kit";
import { PatternState, WriteButton } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  DataTable,
  FormGrid,
  FormGridItem,
  Modal,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { BookingStart } from "../routes";
import { useHouse } from "./house";
import { askedOf, firstStay, StayFields, stayIssues } from "./stay";
import type { StayDraft } from "./stay";
import type { TypePlace } from "./types";
import { readOnlyAs } from "../parts/record-table";

/** Müsaitlik sor: what a caller asks on the phone, every type with its place and its prices. */
const AskDialog = ({
  onClose,
  onBook,
}: {
  readonly onClose: () => void;
  readonly onBook: (start: BookingStart) => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const house = useHouse();
  const [stay, setStay] = useState<StayDraft>(() => firstStay());
  const [isAnswered, setAnswered] = useState(false);
  const asked = askedOf(stay);
  const answer = useLoad(
    () =>
      asked === null
        ? Promise.resolve([])
        : call<readonly TypePlace[]>("rooms.availability", asked),
    [JSON.stringify(asked)]
  );
  const rows = asked === null ? [] : (answer.data ?? []);
  const boards = (house?.boards ?? []).filter(({ value }) =>
    rows.some(({ prices }) => prices.some(({ board }) => board === value))
  );
  const isByRoom = house?.isByRoom === true;
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Müsaitlik sor"
      size="standard"
      testId="ask-dialog"
    >
      <div
        // Enter in a field goes on to the answer: said in a line, its first button in hand.
        onKeyDown={(event) => {
          if (
            event.key !== "Enter" ||
            !(event.target instanceof HTMLInputElement)
          )
            return;
          event.preventDefault();
          setAnswered(true);
          event.currentTarget
            .querySelector<HTMLElement>("table button")
            ?.focus();
        }}
      >
        <FormGrid>
          <StayFields
            stay={stay}
            errors={stayIssues(stay)}
            onChange={(patch) => setStay((kept) => ({ ...kept, ...patch }))}
          />
          {isAnswered && asked !== null && answer.data !== null && (
            <FormGridItem span={12}>
              <p role="status">
                {isByRoom
                  ? `${String(rows.filter(({ free, issue }) => free > 0 && issue === null).length)} oda boş.`
                  : `${String(rows.filter(({ free, issue }) => free > 0 && issue === null).length)} oda tipinde boş oda var.`}
              </p>
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <PatternState
              isLoading={answer.data === null || house === null}
              error={answer.error}
              onRetry={answer.reload}
            >
              <DataTable<TypePlace>
                label={term(isByRoom ? "room.plural" : "roomType.plural")}
                rows={rows}
                getRowKey={(row) => row.id}
                emptyMessage={
                  asked === null
                    ? "Tarihleri ve kişi sayısını yazın."
                    : "Henüz oda yok; Odalar'dan ekleyin."
                }
                columns={readOnlyAs("computed", [
                  {
                    key: "name",
                    label: term(isByRoom ? "room" : "roomType"),
                    isAlwaysVisible: true,
                    render: (row) => row.name,
                  },
                  {
                    key: "free",
                    label: "Boş",
                    isAlwaysVisible: true,
                    render: (row) =>
                      row.issue !== null
                        ? "Sığmaz"
                        : row.free === 0
                          ? row.isHeld
                            ? "Acentada"
                            : "Dolu"
                          : isByRoom
                            ? "Boş"
                            : `${String(row.free)} / ${String(row.roomCount)}`,
                  },
                  ...boards.map(({ value, label }) => ({
                    key: value,
                    label,
                    isMoney: true,
                    render: (row: TypePlace) => {
                      const price = row.prices.find(
                        ({ board }) => board === value
                      );
                      return price === undefined
                        ? "–"
                        : formatMoney(price.total as never);
                    },
                  })),
                  {
                    key: "actions",
                    srLabel: "İşlemler",
                    isAlwaysVisible: true,
                    render: (row) =>
                      row.free === 0 ||
                      row.issue !== null ||
                      asked === null ? null : (
                        <WriteButton
                          type="button"
                          variant={UIVariant.SECONDARY}
                          size={UISize.XSMALL}
                          aria-label={`${row.name}: rezervasyon yap`}
                          onClick={() =>
                            onBook({
                              ...asked,
                              roomType: row.id,
                              ...(row.prices[0] === undefined
                                ? {}
                                : { board: row.prices[0].board }),
                            })
                          }
                        >
                          Rezervasyon yap
                        </WriteButton>
                      ),
                  },
                ])}
              />
            </PatternState>
          </FormGridItem>
        </FormGrid>
      </div>
    </Modal>
  );
};

export { AskDialog };
