// The papers wear only classes a stylesheet they are printed with has: a class nobody defines says
// nothing, and an amount that should stand at the right of its column stands at the left.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

it("has no class in a paper that no stylesheet of the papers defines", () => {
  const sources = readdirSync(join(ROOT, "lib/sqlite"))
    .filter((file) => file.endsWith(".ts"))
    .map((file) => ({ file, text: read(`lib/sqlite/${file}`) }));
  const css = [
    read("node_modules/@handijitcom/document-theme/build/styles.css"),
    // What a paper styles itself: a rule of its own beside its source.
    ...sources.flatMap(({ text }) =>
      [...text.matchAll(/\.[a-z][\w-]*(?=[^`"<>{}]*\{[a-z-]+:)/gu)].map(
        ([own]) => own
      )
    ),
  ].join("\n");
  const known = new Set(
    [...css.matchAll(/\.([a-z][\w-]*)/gu)].map(([, name]) => name)
  );
  const used = sources.flatMap(({ file, text }) =>
    [...text.matchAll(/class="([^"${}]*)/gu)].flatMap(([, names = ""]) =>
      names
        .split(/\s+/u)
        .filter(Boolean)
        .map((name) => ({ file, name }))
    )
  );
  expect(used.length).toBeGreaterThan(20);
  expect(used.filter(({ name }) => !known.has(name))).toEqual([]);
});
