import { RulesPanel, useNavigation } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import type { ReactElement } from "react";
import { useState } from "react";

import { useHouse } from "../booking/house";
import { ContractDialog, contractsTab } from "./contracts";
import type { Panel } from "../parts/panel";
import { TabbedList } from "../parts/list";
import type { PricesTab, Route } from "../routes";
import { PriceList } from "./price-list";
import {
  ExtraSettings,
  useBoardSettings,
  useChildSettings,
  useSeasonSettings,
  useWeekendSettings,
} from "./settings-sections";
import {
  useCancelSettings,
  useDueSettings,
  useTaxSettings,
} from "./money-settings";

const PriceRules = (): ReactElement => (
  <RulesPanel
    sections={[
      { id: "seasons", label: "Sezonlar", ...useSeasonSettings() },
      {
        id: "boards",
        label: "Satılan pansiyon tipleri",
        ...useBoardSettings(),
      },
      { id: "weekend", label: "Hafta sonu geceleri", ...useWeekendSettings() },
      { id: "children", label: "Çocuk fiyatı", ...useChildSettings() },
      { id: "cancel", label: "İptal kesintisi", ...useCancelSettings() },
      { id: "tax", label: "Konaklama vergisi", ...useTaxSettings() },
      { id: "due", label: "Firma ve acenta hesabı", ...useDueSettings() },
    ]}
  />
);

/** Fiyatlar: the price list, the agencies' contracts, what is sold beside the room, the rules. */
const PricesPage = ({
  tab = "list",
}: {
  readonly tab?: PricesTab;
}): ReactElement | null => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const house = useHouse();
  const [isAdding, setAdding] = useState(false);
  if (house === null) return null;
  const add = {
    label: "Yeni acenta kontratı",
    onClick: () => setAdding(true),
  };
  const lists: readonly Panel[] = [
    { id: "list", label: "Fiyatlar", content: <PriceList /> },
  ];
  const others: readonly Panel[] = [
    { id: "extras", label: term("extra.plural"), content: <ExtraSettings /> },
    { id: "rules", label: "Kurallar", content: <PriceRules /> },
  ];
  return (
    <>
      <TabbedList
        title="Fiyatlar"
        tab={tab}
        onTab={(id) =>
          navigation.replace({ view: "prices", tab: id as PricesTab })
        }
        first={lists}
        tabs={
          house.hasAgencies
            ? [
                contractsTab({
                  add,
                  onOpen: (id) => navigation.navigate({ view: "contract", id }),
                }),
              ]
            : []
        }
        panels={others}
        primaryAction={add}
        testId="prices"
      />
      {isAdding && (
        <ContractDialog
          row={null}
          onClose={() => setAdding(false)}
          onSaved={(id) => {
            setAdding(false);
            navigation.navigate({ view: "contract", id });
          }}
        />
      )}
    </>
  );
};

export { PricesPage };
