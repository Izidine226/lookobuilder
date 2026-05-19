import { describe, expect, it } from "vitest";
import {
  CREDIT_USD_VALUE,
  GLOBAL_MARKUP,
  creditsToUsd,
  markupFor,
  usdToCredits,
} from "./markup";

describe("markup — markupFor", () => {
  it("returns the global markup for unknown ops", () => {
    expect(markupFor("video_gen")).toBe(GLOBAL_MARKUP);
    expect(markupFor("image_gen")).toBe(GLOBAL_MARKUP);
    expect(markupFor("anything-else")).toBe(GLOBAL_MARKUP);
  });
});

describe("markup — usdToCredits", () => {
  it("applies markup and converts to credits", () => {
    const breakdown = usdToCredits(0.1, "video_gen");
    // 0.10 * 2.5 = 0.25 selling → 25 credits
    expect(breakdown.provider_cost_usd).toBe(0.1);
    expect(breakdown.markup).toBe(2.5);
    expect(breakdown.selling_usd).toBe(0.25);
    expect(breakdown.credits).toBe(25);
  });

  it("rounds UP to the next integer credit so micro-debits don't drift to zero", () => {
    // 0.0111 * 2.5 = 0.02775 → ceil(2.775) = 3 credits
    const breakdown = usdToCredits(0.0111, "image_gen");
    expect(breakdown.credits).toBe(3);
  });

  it("floors every non-zero debit at 1 credit", () => {
    // $0.00001 (a translate call) * 2.5 = $0.000025 → 0.0025 cr → 1 cr floor
    const tiny = usdToCredits(0.00001, "text_gen");
    expect(tiny.credits).toBe(1);
  });

  it("returns exactly 0 credits for a $0 cost (no synthetic floor)", () => {
    const breakdown = usdToCredits(0, "image_gen");
    expect(breakdown.credits).toBe(0);
  });
});

describe("markup — creditsToUsd", () => {
  it("converts credits back to the selling USD amount", () => {
    expect(creditsToUsd(100)).toBeCloseTo(1, 5);
    expect(creditsToUsd(25)).toBeCloseTo(0.25, 5);
  });

  it("uses the canonical 1 credit = $0.01 ratio", () => {
    expect(CREDIT_USD_VALUE).toBe(0.01);
  });
});

describe("markup — roundtrip invariant", () => {
  it("never under-charges: credits→USD is always ≥ true selling price", () => {
    // Integer rounding means the gap can be up to ~$0.01 (one full
    // credit). Invariant: the user pays at least the markup'd cost.
    for (const cost of [0.001, 0.0077, 0.077, 0.5, 1.234]) {
      const breakdown = usdToCredits(cost, "video_gen");
      const backToUsd = creditsToUsd(breakdown.credits);
      expect(backToUsd).toBeGreaterThanOrEqual(breakdown.selling_usd);
    }
  });
});
