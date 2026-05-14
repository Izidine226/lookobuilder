/**
 * Inngest cron — pull LiteLLM spend rows into our credit_transactions
 * ledger every minute.
 *
 * Runs server-side via Inngest's cron trigger. Each run is short (one
 * SQL query + N inserts), idempotent, and logs the outcome via the
 * Inngest dashboard so misses are visible.
 *
 * Tuning:
 *   - Cron expression: "* * * * *" (every minute). Bump if you want
 *     less load on the gateway DB (e.g. "*​/5 * * * *" for 5min).
 *   - Concurrency 1: never two runs in parallel — they'd race on the
 *     dedupe SELECT.
 */

import { inngest } from "@/lib/inngest/client";
import { syncLiteLlmSpend } from "@/lib/credits/litellm-sync";
import { logger } from "@/lib/logging/logger";

export const syncLiteLlmSpendCron = inngest.createFunction(
  {
    id: "sync-litellm-spend-cron",
    name: "Sync LiteLLM spend → ledger (every minute)",
    triggers: [{ cron: "* * * * *" }],
    concurrency: 1,
  },
  async ({ step, runId }) => {
    return step.run("sync", async () => {
      const startedAt = Date.now();
      try {
        const result = await syncLiteLlmSpend();
        // Only emit a log row when something happened — otherwise this
        // cron would fill app_logs with 60 noise rows/hour.
        if (result.imported > 0 || result.errors > 0) {
          logger.info({
            source: "cron",
            event: "cron.sync_litellm.ok",
            status: "ok",
            duration_ms: Date.now() - startedAt,
            inngest_run_id: runId,
            metadata: result as unknown as Record<string, unknown>,
          });
        }
        return result;
      } catch (err) {
        logger.error({
          source: "cron",
          event: "cron.sync_litellm.error",
          status: "error",
          duration_ms: Date.now() - startedAt,
          error_message: err instanceof Error ? err.message : String(err),
          inngest_run_id: runId,
        });
        throw err;
      }
    });
  },
);
