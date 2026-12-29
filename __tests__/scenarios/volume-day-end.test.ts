// S12b: three years of a till that takes cash: counted every evening, and never counted at all.
// Run by hand (`VOLUME=1 npx vitest run volume-day-end`).
import { performance } from "node:perf_hooks";

import { expect, it } from "vitest";

import { copier } from "../support/copier";
import { on, smallHotel, tl } from "../support/house";

const DAYS = Number(process.env["VOLUME_DAYS"] ?? 1_095);
/** What is collected in a day, half of it in cash. */
const PAYMENTS = 200;

type Till = {
  readonly comparisons: readonly { readonly expected: number }[];
  readonly summary: {
    readonly expected: number;
    readonly movementCount: number;
    readonly session: { readonly id: string };
  };
};

it.runIf(process.env["VOLUME"] === "1").each([true, false])(
  "answers the till's screens in time after three years (counted every evening: %s)",
  { timeout: 1_800_000 },
  (isCounted) => {
    const house = smallHotel();
    const guest = house.add("party.account", {
      name: "Çınar Demir",
      phone: "+905330001234",
    });
    const collect = (method: string): void => {
      house.call("billing.collect", {
        guest: guest.id,
        amount: tl(100),
        method,
        // What is taken over the debt is the guest's credit.
        accept: ["over_debt"],
      });
    };
    const read = (): Till =>
      house.call<{ tills: readonly [Till] }>("treasury.session.read").tills[0];
    const counts = () => {
      const { expected, session } = read().summary;
      return [{ sessionId: session.id, counted: expected }];
    };
    collect("cash");
    collect("card");
    const { data } = house.engine();
    const { db } = data;
    const only = (sql: string): string =>
      (db.prepare(sql).get() as { id: string }).id;
    const session = only("SELECT id FROM treasury_session");
    if (isCounted) house.call("treasury.session.close", { counts: counts() });
    // The night after: the day is closed as well.
    house.days(1);
    if (isCounted) house.call("nightaudit.close", { day: on(0) });
    const write = {
      session: copier(db, "treasury_session", session),
      cash: copier(
        db,
        "treasury_movement",
        only("SELECT id FROM treasury_movement WHERE method = 'cash'")
      ),
      card: copier(
        db,
        "treasury_movement",
        only("SELECT id FROM treasury_movement WHERE method = 'card'")
      ),
      day: isCounted
        ? copier(
            db,
            "accommodation_business_day",
            only("SELECT id FROM accommodation_business_day")
          )
        : null,
    };
    let no = 0;
    for (let back = DAYS; back > 0; back -= 1)
      data.transaction(() => {
        const date = on(-back);
        const at = (minute: number): string =>
          new Date(
            Date.parse(`${date}T06:00:00Z`) + minute * 60_000
          ).toISOString();
        const till = isCounted
          ? write.session({
              opened_at: at(0),
              opening_date: date,
              closed_at: at(840),
              closing_date: date,
            })
          : session;
        write.day?.({ business_date: date, closed_at: at(841) });
        for (let index = 0; index < PAYMENTS; index += 1) {
          no += 1;
          const isCash = index % 2 === 0;
          (isCash ? write.cash : write.card)({
            number: `ESKI-${String(no)}`,
            date,
            created_at: at(index * 4),
            party_movement_id: null,
            ...(isCash ? { session_id: till } : {}),
          });
        }
      });
    if (!isCounted)
      db.prepare(
        "UPDATE treasury_session SET opening_date = ?, opened_at = ? WHERE id = ?"
      ).run(on(-DAYS), `${on(-DAYS)}T06:00:00.000Z`, session);
    // The rows were copied in, so what the accounts hold is added up from them.
    house.engine().services.treasury.rebuildBalances();
    collect("cash");
    collect("card");

    if (process.env["VOLUME_COPY"] !== undefined)
      db.prepare("VACUUM INTO ?").run(
        `${process.env["VOLUME_COPY"]}-${isCounted ? "counted" : "never"}.db`
      );
    const slow: string[] = [];
    const say = (
      name: string,
      limit: number,
      taken: number,
      more: string
    ): void => {
      const isSlow = taken > limit;
      if (isSlow) slow.push(name);
      process.stdout.write(
        `${isCounted ? "counted" : "never"} | ${name}: ${taken.toFixed(0)} ms (limit ${String(limit)}${more})${isSlow ? " RED" : ""}\n`
      );
    };
    const measure = (name: string, limit: number, ask: () => unknown): void => {
      let own = 0;
      const once = (): number => {
        const began = performance.now();
        const before = process.cpuUsage();
        ask();
        const { system, user } = process.cpuUsage(before);
        own = (system + user) / 1_000;
        return performance.now() - began;
      };
      const first = once();
      const taken = Array.from({ length: 5 }, once).toSorted((a, b) => a - b);
      say(
        name,
        limit,
        taken[2] as number,
        `, first ${first.toFixed(0)}, own ${own.toFixed(0)}`
      );
    };
    const page =
      (channel: string, input: object = {}) =>
      (): unknown =>
        house.call(channel, { limit: 100, ...input });
    const half = (DAYS * PAYMENTS) / 2;
    expect(read()).toMatchObject({
      comparisons: [{ expected: isCounted ? tl(100) : (half + 2) * tl(100) }],
      summary: { movementCount: isCounted ? 1 : half + 2 },
    });
    measure("the till's day, opened", 300, read);
    measure("the day to close", 300, () => house.call("nightaudit.read"));
    measure("payments", 300, page("billing.payment:list"));
    measure(
      "payments of a name",
      300,
      page("billing.payment:list", { search: "çınar" })
    );
    measure(
      "payments of nobody",
      300,
      page("billing.payment:list", { search: "qqqq" })
    );
    measure("today", 1_000, () => house.call("dashboard.today"));
    measure(
      "the day ends",
      300,
      page("treasury.session.list", { closed: true })
    );
    measure(
      "the day ends, a search",
      300,
      page("treasury.session.list", { closed: true, search: "12.2025" })
    );
    measure("the days closed", 300, page("nightaudit.list"));
    measure(
      "the days closed, a search",
      300,
      page("nightaudit.list", { search: "12.2025" })
    );
    measure("the book, every year", 2_000, () =>
      house.call("billing.book.read", { from: on(-DAYS), to: on(1) })
    );
    // Each is done once: there is no middle of five.
    const once = (name: string, ask: () => unknown): void => {
      const began = performance.now();
      ask();
      say(name, 1_000, performance.now() - began, "");
    };
    const given = counts();
    once("the till, counted", () =>
      house.call("treasury.session.close", { counts: given })
    );
    house.days(1);
    const { day } = house.call<{ day: string }>("nightaudit.read");
    measure("the day to close, its till counted", 300, () =>
      house.call("nightaudit.read")
    );
    once("the day, closed", () => house.call("nightaudit.close", { day }));
    collect("cash");
    measure("the till's day, opened after it", 300, read);
    expect(slow).toEqual([]);
  }
);
