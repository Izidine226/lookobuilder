/**
 * Credit ledger service.
 *
 * The ONLY module that writes to `credit_transactions`. Server-side only;
 * uses the service-role Supabase client to bypass RLS. Callers (server
 * actions, Inngest workers, webhook receivers) must trust this module to:
 *
 *   - reserve credits before a paid operation (`hold`)
 *   - finalise once the operation succeeds (`commit`)
 *   - reverse on failure (`refund`)
 *   - record one-shot debits when there was no prior hold (`debit`)
 *   - grant credits (free tier reset, manual top-up, future Stripe)
 *
 * Atomicity:
 *   The current implementation does the balance-check + insert in two
 *   round-trips, which is fine for a single-instance dev setup. Under
 *   real concurrent load we'll move the check into a Postgres function
 *   (FOR UPDATE on a balance row, or advisory lock per user). Marked
 *   below as TODO so the upgrade is obvious.
 *
 * SOLID:
 *   - SRP: this file does ledger ops only. Pricing math lives in markup.ts;
 *     LLM cost estimation lives in pricing.ts.
 *   - DIP: Inngest workers / actions / webhook handler all depend on this
 *     interface, not on Supabase directly.
 */

import "server-only";

import { getSupabaseServiceClient } from "@/lib/inngest/supabase-service";
import { logger } from "@/lib/logging/logger";
import {
  type CreditCostBreakdown,
  creditsToUsd,
  usdToCredits,
} from "./markup";

export class InsufficientCreditsError extends Error {
  constructor(
    public readonly required: number,
    public readonly available: number,
  ) {
    super(
      `Crédits insuffisants : ${required.toFixed(2)} requis, ${available.toFixed(2)} disponibles.`,
    );
    this.name = "InsufficientCreditsError";
  }
}

export type CreditBalance = {
  balance: number;
  lifetime_granted: number;
  lifetime_spent: number;
  pending_holds: number;
};

export async function getCreditBalance(userId: string): Promise<CreditBalance> {
  const supabase = getSupabaseServiceClient();
  // biome-ignore lint/suspicious/noExplicitAny: rpc not in generated types
  const { data, error } = await (supabase.rpc as any)("get_credit_balance", {
    p_user_id: userId,
  });
  if (error) throw new Error(`getCreditBalance: ${error.message}`);
  // biome-ignore lint/suspicious/noExplicitAny: untyped rpc return
  const row = (Array.isArray(data) ? data[0] : data) as any;
  return {
    balance: Number(row?.balance ?? 0),
    lifetime_granted: Number(row?.lifetime_granted ?? 0),
    lifetime_spent: Number(row?.lifetime_spent ?? 0),
    pending_holds: Number(row?.pending_holds ?? 0),
  };
}

export type EntityRef = {
  ref_kind: "scene" | "shot" | "character" | "location" | "manual";
  ref_id?: string | null;
};

export type ProviderRef = {
  provider?: string;
  model?: string;
  litellm_request_id?: string;
  litellm_key_alias?: string;
};

export type HoldInput = EntityRef &
  ProviderRef & {
    user_id: string;
    operation: string;            // image_gen / video_gen / text_gen / describe
    provider_cost_usd: number;    // raw provider cost
    description?: string;
    metadata?: Record<string, unknown>;
    // Optional explicit scope fields. When `ref_kind`/`ref_id` already
    // capture the entity, these are redundant — but the logger likes them
    // typed directly so the admin dashboard can filter by scene_id.
    series_id?: string | null;
    scene_id?: string | null;
    shot_id?: string | null;
  };

/**
 * Reserve credits for an operation that's about to fire. Returns the
 * created transaction id (used as parent_tx_id by commit/refund).
 *
 * Throws InsufficientCreditsError if the user can't afford it. Callers
 * should translate to a user-facing message and refuse the action.
 */
export async function holdCredits(
  input: HoldInput,
): Promise<{ tx_id: string; breakdown: CreditCostBreakdown }> {
  const breakdown = usdToCredits(input.provider_cost_usd, input.operation);
  const supabase = getSupabaseServiceClient();

  // TODO(concurrency): move to a single-statement Postgres function with
  // row locking. Today's two-step is OK for moderate load.
  const { balance } = await getCreditBalance(input.user_id);
  if (balance < breakdown.credits) {
    logger.warn({
      source: "credit",
      event: "credit.hold.insufficient",
      status: "error",
      user_id: input.user_id,
      scene_id: input.scene_id ?? null,
      shot_id: input.shot_id ?? null,
      provider: input.provider ?? null,
      error_message: `Need ${breakdown.credits}, have ${balance}`,
      metadata: {
        required: breakdown.credits,
        available: balance,
        operation: input.operation,
      },
    });
    throw new InsufficientCreditsError(breakdown.credits, balance);
  }

  const { data, error } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: ledger not yet in types
    .from("credit_transactions" as any)
    .insert({
      user_id: input.user_id,
      kind: "hold",
      amount_credits: -breakdown.credits, // negative
      provider_cost_usd: breakdown.provider_cost_usd,
      markup_applied: breakdown.markup,
      ref_kind: input.ref_kind,
      ref_id: input.ref_id ?? null,
      provider: input.provider ?? null,
      model: input.model ?? null,
      litellm_request_id: input.litellm_request_id ?? null,
      litellm_key_alias: input.litellm_key_alias ?? null,
      description: input.description ?? null,
      metadata: input.metadata ?? {},
    })
    .select("id")
    .single();
  if (error) throw new Error(`holdCredits: ${error.message}`);
  // biome-ignore lint/suspicious/noExplicitAny: untyped insert return
  const tx_id = (data as any).id as string;
  logger.info({
    source: "credit",
    event: "credit.hold.created",
    status: "ok",
    user_id: input.user_id,
    series_id: input.series_id ?? null,
    scene_id: input.scene_id ?? null,
    shot_id: input.shot_id ?? null,
    provider: input.provider ?? null,
    model: input.model ?? null,
    metadata: {
      tx_id,
      credits: breakdown.credits,
      provider_cost_usd: breakdown.provider_cost_usd,
      markup: breakdown.markup,
      operation: input.operation,
      balance_after: balance - breakdown.credits,
    },
  });
  return { tx_id, breakdown };
}

/**
 * Settle a hold: marks it final. Inserts a 0-amount `commit` row with
 * parent_tx_id pointing at the original hold. The balance was already
 * decremented at hold time — commit is purely an audit marker.
 *
 * Optionally adjusts the final cost (e.g. provider returned a slightly
 * different actual_seconds than the estimate). Pass `actualUsdCost` to
 * recompute; we delta-adjust by emitting a small refund or extra debit.
 */
export async function commitHold(params: {
  user_id: string;
  hold_tx_id: string;
  actual_usd_cost?: number;
  operation: string;
  description?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const supabase = getSupabaseServiceClient();

  // Read original hold to know how many credits to potentially adjust.
  const { data: holdRow, error: holdErr } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: ledger not yet in types
    .from("credit_transactions" as any)
    .select("amount_credits, provider_cost_usd")
    .eq("id", params.hold_tx_id)
    .maybeSingle();
  if (holdErr) throw new Error(`commitHold read: ${holdErr.message}`);
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  const hold = holdRow as any;
  if (!hold) throw new Error("commitHold: hold tx not found");

  // Insert commit marker.
  const commitInsert = supabase
    // biome-ignore lint/suspicious/noExplicitAny: ledger not yet in types
    .from("credit_transactions" as any)
    .insert({
      user_id: params.user_id,
      kind: "commit",
      amount_credits: 0,
      provider_cost_usd: params.actual_usd_cost ?? hold.provider_cost_usd,
      parent_tx_id: params.hold_tx_id,
      description: params.description ?? "Settle hold",
      metadata: params.metadata ?? {},
    });

  const { error: commitErr } = await commitInsert;
  if (commitErr) throw new Error(`commitHold insert: ${commitErr.message}`);

  // Delta adjustment if actual cost diverged.
  if (params.actual_usd_cost !== undefined) {
    const heldCredits = Math.abs(Number(hold.amount_credits));
    const actualBreakdown = usdToCredits(params.actual_usd_cost, params.operation);
    const delta = actualBreakdown.credits - heldCredits;
    if (Math.abs(delta) >= 0.01) {
      const { error: deltaErr } = await supabase
        // biome-ignore lint/suspicious/noExplicitAny: ledger not yet in types
        .from("credit_transactions" as any)
        .insert({
          user_id: params.user_id,
          kind: delta > 0 ? "debit" : "refund",
          amount_credits: -delta, // if delta > 0 → -delta (extra debit). if delta < 0 → +abs (refund).
          provider_cost_usd: Math.abs(actualBreakdown.provider_cost_usd - Number(hold.provider_cost_usd)),
          markup_applied: actualBreakdown.markup,
          parent_tx_id: params.hold_tx_id,
          description: `Adjustment vs hold (${delta > 0 ? "extra" : "refund"})`,
        });
      if (deltaErr) throw new Error(`commitHold delta: ${deltaErr.message}`);
    }
  }
}

/**
 * Reverse a hold (or a finalised debit). Inserts a `refund` row with
 * positive amount equal to the original (negative) amount_credits.
 *
 * Idempotent in spirit: if a commit already exists for this hold, the
 * caller should NOT also refund it. We don't enforce that here (a partial
 * refund is sometimes valid) — Inngest workers code their own logic.
 */
export async function refundHold(params: {
  user_id: string;
  hold_tx_id: string;
  reason: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const supabase = getSupabaseServiceClient();

  const { data: holdRow, error } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: ledger not yet in types
    .from("credit_transactions" as any)
    .select("amount_credits, provider, model")
    .eq("id", params.hold_tx_id)
    .maybeSingle();
  if (error) throw new Error(`refundHold read: ${error.message}`);
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  const hold = holdRow as any;
  if (!hold) throw new Error("refundHold: hold tx not found");

  const refundAmount = Math.abs(Number(hold.amount_credits));

  const { error: insertErr } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: ledger not yet in types
    .from("credit_transactions" as any)
    .insert({
      user_id: params.user_id,
      kind: "refund",
      amount_credits: refundAmount, // positive
      parent_tx_id: params.hold_tx_id,
      provider: hold.provider,
      model: hold.model,
      description: params.reason,
      metadata: params.metadata ?? {},
    });
  if (insertErr) throw new Error(`refundHold insert: ${insertErr.message}`);
  logger.info({
    source: "credit",
    event: "credit.refund.created",
    status: "ok",
    user_id: params.user_id,
    provider: hold.provider ?? null,
    model: hold.model ?? null,
    metadata: {
      parent_tx_id: params.hold_tx_id,
      credits_refunded: refundAmount,
      reason: params.reason,
    },
  });
}

/**
 * One-shot debit (no prior hold). Used by:
 *   - LiteLLM webhook (we discover the cost AFTER the call)
 *   - Sync user-blocking actions where we trust the result
 *
 * If the user goes negative, we still insert — keeping the audit trail
 * intact. The next call's hold will be refused by InsufficientCreditsError.
 */
export async function debitCredits(input: HoldInput): Promise<void> {
  const breakdown = usdToCredits(input.provider_cost_usd, input.operation);
  const supabase = getSupabaseServiceClient();

  const { error } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: ledger not yet in types
    .from("credit_transactions" as any)
    .insert({
      user_id: input.user_id,
      kind: "debit",
      amount_credits: -breakdown.credits,
      provider_cost_usd: breakdown.provider_cost_usd,
      markup_applied: breakdown.markup,
      ref_kind: input.ref_kind,
      ref_id: input.ref_id ?? null,
      provider: input.provider ?? null,
      model: input.model ?? null,
      litellm_request_id: input.litellm_request_id ?? null,
      litellm_key_alias: input.litellm_key_alias ?? null,
      description: input.description ?? null,
      metadata: input.metadata ?? {},
    });
  if (error) throw new Error(`debitCredits: ${error.message}`);
}

/**
 * Grant credits (positive). Used for free tier resets, manual top-ups,
 * Stripe purchases (later).
 */
export async function grantCredits(params: {
  user_id: string;
  credits: number;
  reason: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  if (params.credits <= 0) {
    throw new Error("grantCredits: amount must be positive");
  }
  const supabase = getSupabaseServiceClient();
  const { error } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: ledger not yet in types
    .from("credit_transactions" as any)
    .insert({
      user_id: params.user_id,
      kind: "grant",
      amount_credits: params.credits,
      description: params.reason,
      metadata: params.metadata ?? {},
    });
  if (error) throw new Error(`grantCredits: ${error.message}`);
}

const SIGNUP_GRANT_TAG = "signup_grant_v1";

/**
 * Idempotent first-time signup grant. Tagged via metadata so we can
 * detect prior runs without changing the schema. Safe to call from the
 * auth callback on every login — only the first call inserts a row.
 *
 * Returns `true` when a grant was inserted, `false` when the user
 * already had one.
 */
export async function ensureSignupGrant(params: {
  user_id: string;
  credits: number;
  reason?: string;
}): Promise<boolean> {
  const supabase = getSupabaseServiceClient();
  const { data: existing, error: readErr } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: ledger not yet in types
    .from("credit_transactions" as any)
    .select("id")
    .eq("user_id", params.user_id)
    .eq("kind", "grant")
    .filter("metadata->>tag", "eq", SIGNUP_GRANT_TAG)
    .limit(1)
    .maybeSingle();
  if (readErr) throw new Error(`ensureSignupGrant read: ${readErr.message}`);
  if (existing) return false;

  await grantCredits({
    user_id: params.user_id,
    credits: params.credits,
    reason: params.reason ?? "Free tier — signup grant",
    metadata: { tag: SIGNUP_GRANT_TAG },
  });
  return true;
}

// Re-export pricing helpers for convenience.
export { creditsToUsd, usdToCredits };
