import { RulesPanel } from "@handijitcom/app-kit/react";
import type { SettingsSectionState } from "@handijitcom/app-kit/program-react";
import type { ReactElement, ReactNode } from "react";

/** A tab after a page's lists: a small list or the page's rules (TASARIM section 2). */
type Panel = {
  readonly id: string;
  readonly label: string;
  readonly content: ReactNode;
};

/** One group of rules as a tab's content, with its own "Kaydet". */
const Rules = ({
  title,
  settings,
}: {
  readonly title: string;
  readonly settings: SettingsSectionState;
}): ReactElement => (
  <RulesPanel sections={[{ id: "rules", label: title, ...settings }]} />
);

export type { Panel };
export { Rules };
