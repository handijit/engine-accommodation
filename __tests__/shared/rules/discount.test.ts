import {
  discountLabel,
  discountOf,
  discountOn,
  shareDiscount,
} from "@handijitcom/engine-accommodation";
import type { DiscountedGroup } from "@handijitcom/engine-accommodation";
import { describe, expect, it } from "vitest";

const part = (
  gross: number,
  posted = 0,
  takes: DiscountedGroup["takes"] = "part"
): DiscountedGroup => ({ gross, posted, takes });

describe("the discount of a whole booking", () => {
  it("is a rate, an amount or none", () => {
    expect(discountOf({ discount_rate: 1_000, discount_amount: null })).toEqual(
      { rate: 1_000 }
    );
    expect(discountOf({ discount_rate: null, discount_amount: 250 })).toEqual({
      amount: 250,
    });
    expect(discountOf({ discount_rate: null, discount_amount: null })).toBe(
      null
    );
    expect(discountLabel({ rate: 1_250 })).toBe("İskonto (%12,5)");
    expect(discountLabel({ amount: 5 })).toBe("İskonto");
    expect(discountLabel(null)).toBe("İskonto");
    expect(discountOn({ rate: 1_000 }, 999)).toBe(100);
    expect(discountOn({ amount: 1_000 }, 999)).toBe(999);
    expect(discountOn(null, 999)).toBe(0);
  });

  it("counts a rate of each part by itself", () => {
    expect(
      shareDiscount({ rate: 1_000 }, [
        part(1_000),
        part(55, 5),
        part(900, 0, "none"),
        part(900, 70, "fixed"),
        part(-10),
      ])
    ).toEqual([100, 6, 0, 70, 0]);
    expect(shareDiscount(null, [part(1_000, 100)])).toEqual([0]);
  });

  it("gives an amount to the first with room for it and leaves it there", () => {
    const amount = { amount: 300 };
    expect(shareDiscount(amount, [part(200), part(500)])).toEqual([200, 100]);
    // More nights came: what the extra has stays with it.
    expect(shareDiscount(amount, [part(900, 200), part(500, 100)])).toEqual([
      200, 100,
    ]);
    // The extra was taken back: its share goes to who has room.
    expect(shareDiscount(amount, [part(900, 200), part(0, 100)])).toEqual([
      300, 0,
    ]);
    // Only so much is there: the rest waits.
    expect(shareDiscount(amount, [part(100)])).toEqual([100]);
  });

  it("takes a smaller amount off the last ones first, never off a closed account", () => {
    expect(
      shareDiscount({ amount: 100 }, [
        part(500, 200),
        part(500, 50),
        part(500, 60, "fixed"),
        part(500, 10, "none"),
      ])
    ).toEqual([40, 0, 60, 0]);
  });
});
