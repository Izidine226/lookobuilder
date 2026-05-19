/**
 * Markup configuration — converts provider USD cost into credits charged
 * to the user. Single source of truth for billing math.
 *
 * Rule (validated): credits are denominated as 1 credit = $0.01 SELLING
 * price. Markup is applied to the raw provider cost before conversion.
 *
 * Examples:
 *   provider_cost = $0.10 (Kling-v3 5s @ $0.50/clip... actually $0.50 → 50¢ × 2.5 = $1.25 → 125 cr.)
 *   markup        = 2.5
 *   selling_usd   = $0.25
 *   credits       = 25
 *
 * SOLID: pure functions, zero side-effects. Workers and webhook handler
 * both call into this module so a markup change is a one-file edit.
 */

export const CREDIT_USD_VALUE = 0.01; // 1 credit = $0.01

/**
 * Per-operation markup. Defaults to GLOBAL_MARKUP unless overridden.
 * Tuning: heavier ops (video) carry full markup; lightweight ops
 * (describe character) can be flat-priced if you prefer that UX —
 * for now we apply markup uniformly.
 */
export const GLOBAL_MARKUP = 2.5;

const PER_OPERATION_MARKUP: Partial<
  Record<"image_gen" | "video_gen" | "text_gen" | "describe", number>
> = {
  // Override per operation if you want to tune individually:
  // describe: 1.0,  // sell at cost
  // video_gen: 3.0,
};

export function markupFor(operation: string): number {
  return PER_OPERATION_MARKUP[operation as keyof typeof PER_OPERATION_MARKUP] ?? GLOBAL_MARKUP;
}

export type CreditCostBreakdown = {
  provider_cost_usd: number;
  markup: number;
  selling_usd: number;
  credits: number;
};

/**
 * Convert a USD provider cost into the credit amount we charge the user.
 *
 * Rounding policy (validated 2026-05-18): integer credits with a
 * minimum of 1 per debit. Two consequences:
 *   - Micro-ops (translate, describe) all cost 1 cr — no fractional
 *     debits clutter the ledger.
 *   - Anything genuinely free (providerCostUsd === 0) stays at 0; the
 *     floor only applies when there's a real provider cost to bill.
 *   - The user always pays at LEAST the markup'd cost (Math.ceil) — we
 *     never under-charge on rounding.
 */
export const MIN_CREDITS_PER_DEBIT = 1;

export function usdToCredits(
  providerCostUsd: number,
  operation: string,
): CreditCostBreakdown {
  const markup = markupFor(operation);
  const sellingUsd = providerCostUsd * markup;
  const rawCredits = sellingUsd / CREDIT_USD_VALUE;
  const credits =
    providerCostUsd <= 0
      ? 0
      : Math.max(MIN_CREDITS_PER_DEBIT, Math.ceil(rawCredits));
  return {
    provider_cost_usd: Number(providerCostUsd.toFixed(6)),
    markup,
    selling_usd: Number(sellingUsd.toFixed(6)),
    credits,
  };
}

/** For UI display: convert credits back to a USD amount. */
export function creditsToUsd(credits: number): number {
  return Number((credits * CREDIT_USD_VALUE).toFixed(2));
}
