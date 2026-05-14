/**
 * LiteLLM virtual-key provisioning.
 *
 * One key per user, minted lazily on first need. The key carries a monthly
 * USD budget enforced by the gateway — we don't have to track text-LLM
 * spend ourselves; LiteLLM rejects requests once the budget is exhausted
 * and POSTs a webhook to `/api/litellm-webhook` with the cost on each
 * successful call (we record it in our ledger for unified accounting).
 *
 * SOLID: this module has ONE responsibility — talk to LiteLLM's admin API.
 * Callers (signup hook, manual top-up) treat it as an opaque interface.
 */

import "server-only";

import { getSupabaseServiceClient } from "@/lib/inngest/supabase-service";

const DEFAULT_MONTHLY_BUDGET_USD = 2.0;
const DEFAULT_BUDGET_DURATION = "30d";

export type ProvisionedKey = {
  litellm_key: string;
  litellm_key_alias: string;
  monthly_budget_usd: number;
};

function gatewayBase(): string {
  return process.env.LITELLM_GATEWAY_URL ?? "http://localhost:4000";
}

function masterKey(): string {
  const key = process.env.LITELLM_MASTER_KEY;
  if (!key) {
    throw new Error(
      "LITELLM_MASTER_KEY not set — required to provision virtual keys.",
    );
  }
  return key;
}

/**
 * Idempotent: returns the existing key for this user if any, otherwise
 * mints a new one via LiteLLM's `/key/generate` endpoint and stores it.
 */
export async function ensureLiteLlmKey(
  userId: string,
  options: { monthlyBudgetUsd?: number } = {},
): Promise<ProvisionedKey> {
  const supabase = getSupabaseServiceClient();

  // Existing?
  const { data: existing, error: readErr } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: types not regenerated yet
    .from("user_llm_keys" as any)
    .select("litellm_key, litellm_key_alias, monthly_budget_usd")
    .eq("user_id", userId)
    .maybeSingle();
  if (readErr) throw new Error(`ensureLiteLlmKey read: ${readErr.message}`);
  if (existing) {
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const row = existing as any;
    return {
      litellm_key: row.litellm_key,
      litellm_key_alias: row.litellm_key_alias ?? `looko-${userId}`,
      monthly_budget_usd: Number(row.monthly_budget_usd ?? DEFAULT_MONTHLY_BUDGET_USD),
    };
  }

  // Mint a new one.
  const budget = options.monthlyBudgetUsd ?? DEFAULT_MONTHLY_BUDGET_USD;
  const alias = `looko-${userId}`;

  const res = await fetch(`${gatewayBase()}/key/generate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${masterKey()}`,
    },
    body: JSON.stringify({
      key_alias: alias,
      max_budget: budget,
      budget_duration: DEFAULT_BUDGET_DURATION,
      // Pass our user id so the webhook can attribute spend back to us.
      metadata: { looko_user_id: userId, user_api_key_alias: alias },
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`LiteLLM /key/generate failed: ${res.status} ${body}`);
  }
  const payload = (await res.json()) as { key?: string };
  if (!payload.key) {
    throw new Error("LiteLLM /key/generate returned no key");
  }

  const { error: insertErr } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: types not regenerated yet
    .from("user_llm_keys" as any)
    .insert({
      user_id: userId,
      litellm_key: payload.key,
      litellm_key_alias: alias,
      monthly_budget_usd: budget,
    });
  if (insertErr) {
    throw new Error(`ensureLiteLlmKey persist: ${insertErr.message}`);
  }

  return {
    litellm_key: payload.key,
    litellm_key_alias: alias,
    monthly_budget_usd: budget,
  };
}

/**
 * Convenience: fetch the key for a user without minting. Returns null if
 * none exists yet.
 */
export async function getLiteLlmKey(
  userId: string,
): Promise<ProvisionedKey | null> {
  const supabase = getSupabaseServiceClient();
  const { data, error } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: types not regenerated yet
    .from("user_llm_keys" as any)
    .select("litellm_key, litellm_key_alias, monthly_budget_usd")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`getLiteLlmKey: ${error.message}`);
  if (!data) return null;
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  const row = data as any;
  return {
    litellm_key: row.litellm_key,
    litellm_key_alias: row.litellm_key_alias ?? `looko-${userId}`,
    monthly_budget_usd: Number(row.monthly_budget_usd ?? DEFAULT_MONTHLY_BUDGET_USD),
  };
}
