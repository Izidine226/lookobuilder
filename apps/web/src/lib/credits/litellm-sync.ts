/**
 * Pull-mode spend reconciliation from LiteLLM.
 *
 * The `success_callback: ["webhook"]` in LiteLLM's config is intended for
 * alerts (budget exhaustion, rate limit hits) — NOT for per-call spend
 * logging. For accurate billing we instead poll the gateway's
 * `/spend/logs` admin endpoint and translate each row into a `debit`
 * transaction in our Supabase ledger.
 *
 * Idempotency: each LiteLLM row carries a `request_id`; we dedupe via
 * the existing `litellm_request_id` index on `credit_transactions`.
 *
 * Triggering: call `syncLiteLlmSpend()` from an Inngest cron (every
 * 1-5 min), or expose it behind an authenticated `/api/sync-litellm-spend`
 * route the user can hit manually.
 *
 * SOLID: this file owns ONE thing — translate gateway spend to ledger
 * debits. The credit-service.ts has no idea LiteLLM exists; it only sees
 * `debit` rows.
 */

import "server-only";

import { debitCredits } from "./credit-service";
import { getSupabaseServiceClient } from "@/lib/inngest/supabase-service";

type LiteLlmSpendRow = {
  request_id?: string;
  user?: string | null;
  spend?: number;
  model?: string;
  startTime?: string;
  endTime?: string;
  call_type?: string;
  metadata?: {
    user_api_key_alias?: string;
    user_api_key?: string;
  } & Record<string, unknown>;
};

const LOOKO_KEY_PREFIX = "looko-";

/** LiteLLM rejects ISO 8601; use 'YYYY-MM-DD HH:MM:SS' instead. */
function formatLiteLlmDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function extractLookoUserId(row: LiteLlmSpendRow): string | null {
  const alias = row.metadata?.user_api_key_alias;
  if (!alias || !alias.startsWith(LOOKO_KEY_PREFIX)) return null;
  return alias.slice(LOOKO_KEY_PREFIX.length);
}

function inferOperation(callType: string | undefined): string {
  switch (callType) {
    case "image_generation":
      return "image_gen";
    case "embedding":
      return "text_gen";
    default:
      return "text_gen";
  }
}

/**
 * Look up the most recent litellm_request_id we've already imported.
 * Used as the lower bound for the next /spend/logs window so we don't
 * refetch the entire history every run.
 */
async function getCheckpoint(): Promise<string | null> {
  const supabase = getSupabaseServiceClient();
  const { data, error } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: ledger not yet typed
    .from("credit_transactions" as any)
    .select("created_at")
    .not("litellm_request_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.warn("[litellm-sync] checkpoint read failed:", error.message);
    return null;
  }
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  return (data as any)?.created_at ?? null;
}

export type SyncResult = {
  fetched: number;
  imported: number;
  deduped: number;
  skipped_no_user: number;
  skipped_zero_cost: number;
  errors: number;
};

export async function syncLiteLlmSpend(): Promise<SyncResult> {
  const gateway = process.env.LITELLM_GATEWAY_URL;
  const master = process.env.LITELLM_MASTER_KEY;
  if (!gateway || !master) {
    throw new Error("LITELLM_GATEWAY_URL or LITELLM_MASTER_KEY missing");
  }

  const result: SyncResult = {
    fetched: 0,
    imported: 0,
    deduped: 0,
    skipped_no_user: 0,
    skipped_zero_cost: 0,
    errors: 0,
  };

  // Default window: last 24h. LiteLLM's /spend/logs is picky — it
  // expects 'YYYY-MM-DD HH:MM:SS' (no ISO T/Z). Format manually.
  const checkpoint = await getCheckpoint();
  const startDate = formatLiteLlmDate(
    checkpoint
      ? new Date(checkpoint)
      : new Date(Date.now() - 24 * 3600_000),
  );
  const endDate = formatLiteLlmDate(new Date(Date.now() + 60_000));

  const url = new URL(`${gateway}/spend/logs`);
  url.searchParams.set("start_date", startDate);
  url.searchParams.set("end_date", endDate);

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${master}` },
  });
  if (!res.ok) {
    throw new Error(
      `LiteLLM /spend/logs ${res.status}: ${await res.text().catch(() => "")}`,
    );
  }
  // The endpoint returns either an array OR { data: [...] } depending on
  // version. We accept both.
  const payload = (await res.json()) as
    | LiteLlmSpendRow[]
    | { data?: LiteLlmSpendRow[] };
  const rows: LiteLlmSpendRow[] = Array.isArray(payload)
    ? payload
    : (payload?.data ?? []);
  result.fetched = rows.length;

  const supabase = getSupabaseServiceClient();

  for (const row of rows) {
    try {
      const userId = extractLookoUserId(row);
      if (!userId) {
        result.skipped_no_user++;
        continue;
      }
      const cost = Number(row.spend ?? 0);
      if (!cost || Number.isNaN(cost)) {
        result.skipped_zero_cost++;
        continue;
      }

      // Dedupe on request_id.
      if (row.request_id) {
        const { data: existing } = await supabase
          // biome-ignore lint/suspicious/noExplicitAny: ledger not yet typed
          .from("credit_transactions" as any)
          .select("id")
          .eq("litellm_request_id", row.request_id)
          .limit(1)
          .maybeSingle();
        if (existing) {
          result.deduped++;
          continue;
        }
      }

      await debitCredits({
        user_id: userId,
        operation: inferOperation(row.call_type),
        provider_cost_usd: cost,
        provider: "litellm",
        model: row.model ?? "unknown",
        litellm_request_id: row.request_id,
        litellm_key_alias: row.metadata?.user_api_key_alias,
        ref_kind: "manual",
        ref_id: null,
        description: `LiteLLM ${row.model ?? "?"}`,
        metadata: {
          synced_via: "spend_logs_poll",
          startTime: row.startTime,
          endTime: row.endTime,
        },
      });
      result.imported++;
    } catch (err) {
      console.error("[litellm-sync] row failed:", err);
      result.errors++;
    }
  }

  return result;
}
