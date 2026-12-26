// An action that drops its work's promise (`onClick={() => void …}`) stands still until the answer
// and takes a second press. It returns the promise, or says itself that it is at work.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../lib/react");
/** What a button, a menu's item, a row or a page's step is given to do. */
const DROPPED =
  /\bon[A-Z]\w*(=\{|: )(?:\([^)]*\)|\w+) =>\s*(?:\{\s*(?:event\.stopPropagation\(\);\s*)?)?void (?=\w)/g;
/** The same under a name of its own (`const print = (): void => void …`). */
const DECLARED = /const \w+ = \([^)]*\): void =>\s*(?:\{\s*)?void (?=\w)/g;
/** What is not pressed: what is read, typed, scanned or dragged to a form, and what follows a press that is over. */
const NOT_PRESSED =
  /^on(?:Scan|Code|Change|EventChange|Undone|Changed|Dismiss|Start|Paid)\b/;

const dropped = (text: string): readonly number[] => [
  ...[...text.matchAll(DROPPED)]
    .filter(({ 0: found, 1: given, index }) => {
      const before = text.slice(0, index);
      const button = before.slice(before.lastIndexOf("Button\n"));
      return !(
        NOT_PRESSED.test(found) ||
        // A message's own action goes with its press.
        /action: \{\s*label: [^{}]*$/.test(before) ||
        (given === "={" && button.includes("isLoading="))
      );
    })
    .map(({ index }) => index),
  ...[...text.matchAll(DECLARED)].map(({ index }) => index),
];

it("finds a dropped promise in every shape it is written", () => {
  for (const text of [
    "onClick={() => void print(paper)}",
    "onSelect: () =>\n  void work.attempt(1)",
    "onRowActivate={(row) =>\n  void print(row)}",
    "onClick={(event) => {\n event.stopPropagation();\n void print(row);",
    "const share = (): void =>\n  void act(1)",
    "const count = (id: string): void => {\n  void run(id)",
  ])
    expect(dropped(text)).toEqual([0]);
});

it("has no action that drops the promise of its work", () => {
  const found = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .flatMap((file) => {
      const text = readFileSync(join(ROOT, file), "utf8");
      return dropped(text).map(
        (index) => `${file}: ${text.slice(index, index + 80)}`
      );
    });
  expect(found).toEqual([]);
});
