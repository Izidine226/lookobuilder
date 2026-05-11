/**
 * Structured event logger.
 *
 * Design rules (don't compromise):
 *   - Always **non-blocking**. The caller never awaits the insert.
 *     A logging failure must never break the wrapped op.
 *   - Always **typed**. The event name is a free string, but the
 *     `LogContext` shape gates accidental drift.
 *   - Always **server-only**. Uses the service-role Supabase client.
 *   - Console mirror in dev so you don't need to open the dashboard.
 *
 * Convention for event names:
 *   <source>.<noun>.<verb_phrase>
 *   examples:
 *     action.scene_image.started
 *     action.scene_image.completed
 *     provider.nano_banana.error
 *     inngest.generate_scene_video.poll
 *     credit.hold.created
 *     credit.refund.created
 */

import "server-only";

import { getSupabaseServiceClient } from "@/lib/inngest/supabase-service";

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogSource =
  | "action"
  | "inngest"
  | "provider"
  | "gateway"
  | "webhook"
  | "credit"
  | "cron";

export type LogStatus = "started" | "ok" | "error" | "timeout";

export type LogContext = {
  event: string;
  source: LogSource;
  level?: LogLevel;
  user_id?: string | null;
  series_id?: string | null;
  scene_id?: string | null;
  shot_id?: string | null;
  provider?: string | null;
  model?: string | null;
  duration_ms?: number | null;
  status?: LogStatus | null;
  error_message?: string | null;
  inngest_run_id?: string | null;
  inngest_event_id?: string | null;
  trace_id?: string | null;
  metadata?: Record<string, unknown>;
};

/**
 * Generate a short, sortable trace id. Threaded by the originating
 * action through Inngest events + provider constructors so the admin
 * viewer can show an entire user-triggered chain in one filter.
 *
 * Format: `t_<base36 ms><6 random>` — sortable lexicographically by
 * time, opaque enough to not leak structure.
 */
export function newTraceId(): string {
  const ms = Date.now().toString(36);
  const rnd = Math.random().toString(36).slice(2, 8);
  return `t_${ms}${rnd}`;
}

const DEV = process.env.NODE_ENV !== "production";

function consoleMirror(ctx: LogContext): void {
  const level = ctx.level ?? "info";
  const pieces: string[] = [`[${level}]`, ctx.source, ctx.event];
  if (ctx.status) pieces.push(`(${ctx.status})`);
  if (ctx.duration_ms !== undefined && ctx.duration_ms !== null) {
    pieces.push(`${ctx.duration_ms}ms`);
  }
  if (ctx.trace_id) pieces.push(`trace=${ctx.trace_id}`);
  if (ctx.user_id) pieces.push(`user=${ctx.user_id.slice(0, 8)}`);
  if (ctx.scene_id) pieces.push(`scene=${ctx.scene_id.slice(0, 8)}`);
  if (ctx.shot_id) pieces.push(`shot=${ctx.shot_id.slice(0, 8)}`);
  if (ctx.provider) pieces.push(`provider=${ctx.provider}`);
  if (ctx.model) pieces.push(`model=${ctx.model}`);
  if (ctx.error_message) pieces.push(`error="${ctx.error_message}"`);
  const line = pieces.join(" ");
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

/**
 * Fire-and-forget write to `app_logs`. Never throws. Returns
 * immediately — the caller does NOT await it.
 */
export function log(ctx: LogContext): void {
  if (DEV) consoleMirror(ctx);

  // Schedule the DB write on a microtask so the caller continues
  // immediately. Errors are swallowed.
  queueMicrotask(() => {
    void writeLog(ctx);
  });
}

async function writeLog(ctx: LogContext): Promise<void> {
  try {
    const supabase = getSupabaseServiceClient();
    // biome-ignore lint/suspicious/noExplicitAny: app_logs not in generated types
    await (supabase.from("app_logs" as any) as any).insert({
      level: ctx.level ?? "info",
      source: ctx.source,
      event: ctx.event,
      user_id: ctx.user_id ?? null,
      series_id: ctx.series_id ?? null,
      scene_id: ctx.scene_id ?? null,
      shot_id: ctx.shot_id ?? null,
      provider: ctx.provider ?? null,
      model: ctx.model ?? null,
      duration_ms: ctx.duration_ms ?? null,
      status: ctx.status ?? null,
      error_message: ctx.error_message ?? null,
      inngest_run_id: ctx.inngest_run_id ?? null,
      inngest_event_id: ctx.inngest_event_id ?? null,
      trace_id: ctx.trace_id ?? null,
      metadata: ctx.metadata ?? {},
    });
  } catch (err) {
    // Last resort: console only. We never let logging break the request.
    console.error("[logger] write failed:", err);
  }
}

/**
 * Convenience wrappers. Use these in code; `log()` is the lower-level
 * primitive when you need a custom level.
 */
export const logger = {
  debug: (ctx: Omit<LogContext, "level">) => log({ ...ctx, level: "debug" }),
  info: (ctx: Omit<LogContext, "level">) => log({ ...ctx, level: "info" }),
  warn: (ctx: Omit<LogContext, "level">) => log({ ...ctx, level: "warn" }),
  error: (ctx: Omit<LogContext, "level">) => log({ ...ctx, level: "error" }),
};

/**
 * Wrap an async operation with paired started/completed/error logs and
 * an automatic duration_ms. Returns the operation result on success or
 * rethrows the original error.
 *
 *   const result = await timed(
 *     { source: 'provider', event: 'nano_banana.generate', user_id, scene_id },
 *     () => generator.generate(input),
 *   );
 */
export async function timed<T>(
  ctx: Omit<LogContext, "level" | "status" | "duration_ms">,
  fn: () => Promise<T>,
): Promise<T> {
  const startedAt = Date.now();
  logger.info({ ...ctx, event: ctx.event, status: "started" });
  try {
    const result = await fn();
    logger.info({
      ...ctx,
      event: ctx.event,
      status: "ok",
      duration_ms: Date.now() - startedAt,
    });
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({
      ...ctx,
      event: ctx.event,
      status: "error",
      duration_ms: Date.now() - startedAt,
      error_message: message,
      metadata: {
        ...(ctx.metadata ?? {}),
        stack: err instanceof Error ? err.stack?.split("\n").slice(0, 6) : undefined,
      },
    });
    throw err;
  }
}
