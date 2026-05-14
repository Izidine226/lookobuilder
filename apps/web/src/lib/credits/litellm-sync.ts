/**
 * Pull-mode spend reconciliation from LiteLLM.
 *
 * Why direct SQL on the gateway DB instead of the `/spend/logs` HTTP API:
 *   - The HTTP API redacts `request_id`, `model`, and `metadata.*` fields
 *     in some versions, which breaks our user attribution.
 *   - The underlying `LiteLLM_SpendLogs` table is stable, indexed by
 *     `startTime`, and stores the full row.
 *
 * Connection: `LITELLM_DATABASE_URL` (defaults to the docker-compose
 * Postgres on `localhost:5433`). The proxy and us are the only writers
 * to that DB, so a read-only connection is safe.
 *
 * Idempotency: each row carries `request_id`; we dedupe via the existing
 * `litellm_request_id` index on `credit_transactions`.
 *
 * Triggering: call `syncLiteLlmSpend()` from an Inngest cron (every
 * 1-5 min), or hit `GET /api/sync-litellm-spend` (auth: shared secret).
 *
 * SOLID: this file owns ONE thing — translate gateway spend rows to
 * Supabase ledger debits. credit-service.ts has no idea LiteLLM exists.
 */

import "server-only";

import { Pool } from "pg";

import { debitCredits } from "./credit-service";
import { getSupabaseServiceClient } from "@/lib/inngest/supabase-service";

type SpendRow = {
  request_id: string;
  spend: string | number;
  model: string | null;
  startTime: Date;
  endTime: Date | null;
  call_type: string | null;
  user_api_key_alias: string | null;
};

const LOOKO_KEY_PREFIX = "looko-";

let cachedPool: Pool | null = null;

function getGatewayPool(): Pool {
  if (cachedPool) return cachedPool;
  const url =
    process.env.LITELLM_DATABASE_URL ??
    "postgresql://litellm:litellm@localhost:5433/litellm";
  cachedPool = new Pool({
    connectionString: url,
    max: 4,
    idleTimeoutMillis: 30_000,
  });
  return cachedPool;
}

function inferOperation(callType: string | null): string {
  switch (callType) {
    case "image_generation":
      return "image_gen";
    case "embedding":
      return "text_gen";
    default:
      return "text_gen";
  }
}

function extractLookoUserId(alias: string | null): string | null {
  if (!alias || !alias.startsWith(LOOKO_KEY_PREFIX)) return null;
  return alias.slice(LOOKO_KEY_PREFIX.length);
}

/**
 * Last `startTime` we've imported. Stored as the max created_at of
 * litellm-tagged debit rows. Subsequent runs read only newer rows.
 */
async function getCheckpoint(): Promise<Date> {
  const supabase = getSupabaseServiceClient();
  const { data, error } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: ledger not yet typed
    .from("credit_transactions" as any)
    .select("metadata")
    .not("litellm_request_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.warn("[litellm-sync] checkpoint read failed:", error.message);
  }
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  const startTimeStr = (data as any)?.metadata?.startTime;
  if (startTimeStr) return new Date(startTimeStr);
  // First-ever run: pull the last 24h.
  return new Date(Date.now() - 24 * 3600_000);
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
  const result: SyncResult = {
    fetched: 0,
    imported: 0,
    deduped: 0,
    skipped_no_user: 0,
    skipped_zero_cost: 0,
    errors: 0,
  };

  const pool = getGatewayPool();
  const since = await getCheckpoint();

  const { rows } = await pool.query<SpendRow>(
    `select
       request_id,
       spend,
       model,
       "startTime",
       "endTime",
       call_type,
       (metadata->>'user_api_key_alias')::text as user_api_key_alias
     from "LiteLLM_SpendLogs"
     where "startTime" > $1
     order by "startTime" asc
     limit 500`,
    [since],
  );
  result.fetched = rows.length;

  const supabase = getSupabaseServiceClient();

  for (const row of rows) {
    try {
      const userId = extractLookoUserId(row.user_api_key_alias);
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

      await debitCredits({
        user_id: userId,
        operation: inferOperation(row.call_type),
        provider_cost_usd: cost,
        provider: "litellm",
        model: row.model ?? "unknown",
        litellm_request_id: row.request_id,
        litellm_key_alias: row.user_api_key_alias ?? undefined,
        ref_kind: "manual",
        ref_id: null,
        description: `LiteLLM ${row.model ?? "?"}`,
        metadata: {
          synced_via: "spend_logs_sql",
          startTime: row.startTime?.toISOString(),
          endTime: row.endTime?.toISOString(),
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
