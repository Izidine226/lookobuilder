/**
 * Inngest cron — purge old rows from `app_logs`.
 *
 * Rationale: app_logs grows ~10-50 rows per user action. Without
 * retention the table balloons in weeks. We keep 30 days (enough for
 * any reasonable debug session) and rely on the index on `created_at`
 * to make the delete fast.
 *
 * Schedule: once a day at 04:17 UTC (off-peak). Concurrency 1 so a
 * slow delete can't overlap itself.
 *
 * Tuning: bump `RETENTION_DAYS` or change the cron expression — the
 * delete itself scales fine with the partial index.
 */

import { inngest } from "@/lib/inngest/client";
import { getSupabaseServiceClient } from "@/lib/inngest/supabase-service";
import { logger } from "@/lib/logging/logger";

const RETENTION_DAYS = 30;

export const pruneAppLogsCron = inngest.createFunction(
  {
    id: "prune-app-logs-cron",
    name: "Prune app_logs > 30 days (daily)",
    triggers: [{ cron: "17 4 * * *" }],
    concurrency: 1,
  },
  async ({ step, runId }) => {
    return step.run("delete", async () => {
      const startedAt = Date.now();
      const cutoff = new Date(
        Date.now() - RETENTION_DAYS * 24 * 3600_000,
      ).toISOString();
      const supabase = getSupabaseServiceClient();
      const { count, error } = await supabase
        // biome-ignore lint/suspicious/noExplicitAny: app_logs not in generated types
        .from("app_logs" as any)
        .delete({ count: "estimated" })
        .lt("created_at", cutoff);
      if (error) {
        logger.error({
          source: "cron",
          event: "cron.prune_app_logs.error",
          status: "error",
          duration_ms: Date.now() - startedAt,
          inngest_run_id: runId,
          error_message: error.message,
        });
        throw new Error(error.message);
      }
      // Only emit when we deleted something — keep the table quiet.
      if ((count ?? 0) > 0) {
        logger.info({
          source: "cron",
          event: "cron.prune_app_logs.ok",
          status: "ok",
          duration_ms: Date.now() - startedAt,
          inngest_run_id: runId,
          metadata: { deleted: count, cutoff, retention_days: RETENTION_DAYS },
        });
      }
      return { deleted: count ?? 0, cutoff };
    });
  },
);
