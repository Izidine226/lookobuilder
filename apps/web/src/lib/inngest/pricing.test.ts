import { describe, expect, it } from "vitest";
import {
  estimateImageCost,
  estimateTextCost,
  estimateVideoCost,
  getModelPricing,
} from "./pricing";

describe("pricing — getModelPricing", () => {
  it("returns the shape for a known image model", () => {
    expect(getModelPricing("gemini-3-pro-image-preview")).toEqual({
      kind: "per_image",
      usd: 0.04,
    });
  });

  it("returns undefined for unknown model", () => {
    expect(getModelPricing("does-not-exist")).toBeUndefined();
  });
});

describe("pricing — estimateImageCost (Nano Banana Pro)", () => {
  it("returns the flat per-image cost for the known model", () => {
    expect(estimateImageCost("gemini-3-pro-image-preview")).toBe(0.04);
  });

  it("returns undefined when the model is not image-priced", () => {
    expect(estimateImageCost("kling-v3")).toBeUndefined();
    expect(estimateImageCost("gemini-2.5-flash")).toBeUndefined();
  });

  it("returns undefined for unknown model", () => {
    expect(estimateImageCost("unknown")).toBeUndefined();
  });
});

describe("pricing — estimateVideoCost (Kling / Grok per-second)", () => {
  it("multiplies the per-second rate by the duration", () => {
    expect(estimateVideoCost("kling-v3", 5)).toBe(0.5);
    expect(estimateVideoCost("kling-v1-6", 10)).toBe(0.7);
    expect(estimateVideoCost("kling-v3-omni", 5)).toBe(0.6);
    expect(estimateVideoCost("grok-imagine-video", 5)).toBe(0.4);
  });

  it("returns undefined when the model is not video-priced", () => {
    expect(estimateVideoCost("gemini-3-pro-image-preview", 5)).toBeUndefined();
  });

  it("rounds to 6 decimals to avoid float drift", () => {
    const cost = estimateVideoCost("kling-v3", 3);
    expect(cost).toBe(0.3);
  });
});

describe("pricing — estimateTextCost (per-token)", () => {
  it("computes input × in-rate + output × out-rate", () => {
    const cost = estimateTextCost("gemini-2.5-pro", 1000, 500);
    // 0.00000125 * 1000 + 0.000005 * 500 = 0.00125 + 0.0025 = 0.00375
    expect(cost).toBe(0.00375);
  });

  it("handles zero tokens cleanly", () => {
    expect(estimateTextCost("gemini-2.5-flash", 0, 0)).toBe(0);
  });

  it("returns undefined when model is not per-token", () => {
    expect(estimateTextCost("kling-v3", 100, 100)).toBeUndefined();
  });
});
