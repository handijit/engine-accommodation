import { ConfirmDialog } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { act } from "../kit";

/** A question before an act that takes something back; what it is refused for is said. */
const AskFirst = ({
  title,
  description,
  confirmLabel,
  isDanger = true,
  onConfirm,
  onClose,
}: {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  /** Whether it takes something away; a plain question otherwise. */
  readonly isDanger?: boolean;
  readonly onConfirm: () => Promise<void>;
  readonly onClose: () => void;
}): ReactElement => (
  <ConfirmDialog
    isOpen
    variant={isDanger ? "destructive" : "neutral"}
    title={title}
    description={description}
    confirmLabel={confirmLabel}
    onClose={onClose}
    onConfirm={() => act(onConfirm)}
  />
);

export { AskFirst };
