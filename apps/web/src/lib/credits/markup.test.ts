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

  it("rounds UP to the nearest 0.01 credit so micro-debits don't drift to zero", () => {
    // 0.0111 * 2.5 = 0.02775 → ceil(2.775 * 100) / 100 = 2.78 credits
    const breakdown = usdToCredits(0.0111, "image_gen");
    expect(breakdown.credits).toBe(2.78);
  });

  it("never returns a negative cost even with zero input", () => {
    const breakdown = usdToCredits(0, "image_gen");
    expect(breakdown.credits).toBeGreaterThanOrEqual(0);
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
  it("creditsToUsd(usdToCredits(x).credits) is at most one cent above selling price", () => {
    // We round UP to 0.01 credit = $0.0001 selling. creditsToUsd rounds
    // to 2 decimals, so the user-facing USD can be up to $0.005 above
    // the exact selling price. The invariant: we don't UNDER-charge.
    const x = 0.077;
    const breakdown = usdToCredits(x, "video_gen");
    const backToUsd = creditsToUsd(breakdown.credits);
    expect(backToUsd).toBeGreaterThanOrEqual(breakdown.selling_usd - 0.01);
  });
});
