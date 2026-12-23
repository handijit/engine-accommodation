import { MessageDialog } from "@handijitcom/app-kit/program-react";
import type {
  CommonMarks,
  MessageAsk,
} from "@handijitcom/app-kit/program-react";
import { MESSAGE_TEXTS } from "@handijitcom/engine-accommodation";
import type { ReactElement } from "react";

/** Whom a message is written to and the ready texts that fit, the first offered first. */
type MessageTo = {
  readonly name: string;
  readonly phone: string | null;
  readonly asks: readonly MessageAsk[];
};

/** What the program calls the one its texts are written to. */
const COMMON_MARKS: CommonMarks = { recipient: "misafir" };

/** No ready text fits: the message starts empty, in the user's own words. */
const OWN_WORDS: readonly MessageAsk[] = [{ kind: "own", values: {} }];

/** "Mesaj yaz": the program sends nothing; WhatsApp opens with the text. */
const Message = ({
  to: { name, phone, asks },
  onClose,
}: {
  readonly to: MessageTo;
  readonly onClose: () => void;
}): ReactElement => (
  <MessageDialog
    texts={MESSAGE_TEXTS}
    commonMarks={COMMON_MARKS}
    asks={asks.length === 0 ? OWN_WORDS : asks}
    recipient={{ name, phone }}
    onClose={onClose}
  />
);

export type { MessageTo };
export { COMMON_MARKS, Message };
