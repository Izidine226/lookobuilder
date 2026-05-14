/**
 * Single source of truth for provider pricing.
 *
 * SOLID note: kept as pure data + a lookup function so we can later swap to a
 * remote source (e.g. LiteLLM cost endpoint) without touching workers.
 *
 * Prices are USD and are best-effort estimates. They MUST be reviewed against
 * the real provider invoice. Tracking != billing — these numbers feed the
 * dashboard, not customer invoicing.
 */

export type ProviderPricing =
  | { kind: "per_image"; usd: number }
  | { kind: "per_second_video"; usd: number }
  | { kind: "per_token"; usd_input: number; usd_output: number };

const PRICING: Record<string, ProviderPricing> = {
  // Gemini 3 Pro Image (Nano Banana Pro). Image output flat rate.
  "gemini-3-pro-image-preview": { kind: "per_image", usd: 0.04 },

  // Gemini 3 Pro text (used for prompt enhancement / translation).
  "gemini-3-pro": {
    kind: "per_token",
    usd_input: 0.00000125,
    usd_output: 0.00000500,
  },

  // Gemini 2.5 Pro text (current prompt enhancer model).
  "gemini-2.5-pro": {
    kind: "per_token",
    usd_input: 0.00000125,
    usd_output: 0.00000500,
  },

  // Gemini 2.5 Flash (current character/location describer model).
  "gemini-2.5-flash": {
    kind: "per_token",
    usd_input: 0.000000075,
    usd_output: 0.00000030,
  },

  // Kling video — billed per output second. v3 / v1.6 / omni share rate today.
  "kling-v3": { kind: "per_second_video", usd: 0.10 },
  "kling-v1-6": { kind: "per_second_video", usd: 0.07 },
  "kling-v3-omni": { kind: "per_second_video", usd: 0.12 },

  // Grok Imagine — also per output second.
  "grok-imagine-video": { kind: "per_second_video", usd: 0.08 },
};

export function getModelPricing(model: string): ProviderPricing | undefined {
  return PRICING[model];
}

export function estimateImageCost(model: string): number | undefined {
  const p = getModelPricing(model);
  return p?.kind === "per_image" ? p.usd : undefined;
}

export function estimateVideoCost(
  model: string,
  durationSeconds: number,
): number | undefined {
  const p = getModelPricing(model);
  if (p?.kind !== "per_second_video") return undefined;
  return Number((p.usd * durationSeconds).toFixed(6));
}

export function estimateTextCost(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number | undefined {
  const p = getModelPricing(model);
  if (p?.kind !== "per_token") return undefined;
  return Number(
    (p.usd_input * inputTokens + p.usd_output * outputTokens).toFixed(6),
  );
}
