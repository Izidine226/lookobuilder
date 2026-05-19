/**
 * Per-feature credit cost table for text/LLM actions.
 *
 * Pattern: industry-standard flat (or short range) per-action pricing,
 * not live token math. Users see a stable "1 cr" or "1-3 cr" on each
 * button rather than a chiffre dancing as they type.
 *
 * Two responsibilities live here:
 *   - `FEATURE_COST[f].outputCap` is the HARD cap pushed to the gateway
 *     as `max_tokens`, so the displayed `maxCredits` is enforced
 *     server-side (the user can never be charged more than what the
 *     badge promises).
 *   - `FEATURE_COST[f].minCredits` / `maxCredits` are the precomputed
 *     range shown in the UI.
 *
 * The min/max numbers were derived once from the model price tables
 * (gemini-2.5-flash / gemini-2.5-pro) using:
 *   - min: small input (~500 chars) + ~25% of outputCap
 *   - max: large input (~10K chars) + full outputCap
 * then run through `usdToCredits` (markup 2.5×, integer floor 1 cr).
 *
 * Update both numbers AND the cap if you tune pricing — they're a
 * triplet, not independent knobs.
 */

export type FeatureCost = {
  /** Hard cap on output tokens — pushed to the gateway as `max_tokens`. */
  outputCap: number;
  /** Lower bound shown to users (typical small case). */
  minCredits: number;
  /** Upper bound shown to users — guaranteed by the server-side cap. */
  maxCredits: number;
};

export const FEATURE_COST: Record<string, FeatureCost> = {
  generate_script:      { outputCap: 800,  minCredits: 1, maxCredits: 1 },
  decompose_story:      { outputCap: 4000, minCredits: 1, maxCredits: 2 },
  extend_story:         { outputCap: 4000, minCredits: 1, maxCredits: 2 },
  refine_scene:         { outputCap: 1500, minCredits: 1, maxCredits: 1 },
  decompose_shots:      { outputCap: 2500, minCredits: 1, maxCredits: 1 },
  enrich_scene:         { outputCap: 1500, minCredits: 1, maxCredits: 1 },
  adapt_scene:          { outputCap: 2000, minCredits: 2, maxCredits: 4 },
  generate_action_plan: { outputCap: 2048, minCredits: 1, maxCredits: 1 },
  generate_dialogue:    { outputCap: 1500, minCredits: 1, maxCredits: 1 },
  sequence_scene:       { outputCap: 3000, minCredits: 1, maxCredits: 1 },
  enhance_prompt:       { outputCap: 1500, minCredits: 2, maxCredits: 3 },
  describe_character:   { outputCap: 200,  minCredits: 1, maxCredits: 1 },
  translate_to_english: { outputCap: 2000, minCredits: 1, maxCredits: 1 },
};

const FALLBACK: FeatureCost = {
  outputCap: 4000,
  minCredits: 1,
  maxCredits: 5,
};

export function featureCost(feature: string): FeatureCost {
  return FEATURE_COST[feature] ?? FALLBACK;
}

/** Convenience for gateway-text: hard output cap enforced on the call. */
export function featureMaxTokens(feature: string): number {
  return featureCost(feature).outputCap;
}

/**
 * UI helper: formats the credit range as a short label.
 *   { min: 1, max: 1 } → "1 cr"
 *   { min: 1, max: 3 } → "1-3 cr"
 */
export function formatCostLabel(feature: string): string {
  const { minCredits, maxCredits } = featureCost(feature);
  return minCredits === maxCredits
    ? `${minCredits} cr`
    : `${minCredits}-${maxCredits} cr`;
}
