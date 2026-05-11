/**
 * Admin logs API.
 *
 * GET /api/admin/logs?level=&source=&user_id=&scene_id=&since=
 *   - admin-gated (envFlag or app_metadata.role)
 *   - returns up to 200 most recent rows
 *
 * The page polls this every 3 seconds for a live-tail UX.
 */

import { NextResponse, type NextRequest } from "next/server";
import { isAdmin } from "@/lib/auth/admin";
import { getSupabaseServiceClient } from "@/lib/inngest/supabase-service";

export async function GET(request: NextRequest) {
  const { ok } = await isAdmin();
  if (!ok) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const sp = request.nextUrl.searchParams;
  const level = sp.get("level");
  const source = sp.get("source");
  const userId = sp.get("user_id");
  const sceneId = sp.get("scene_id");
  const shotId = sp.get("shot_id");
  const traceId = sp.get("trace_id");
  const since = sp.get("since"); // ISO timestamp
  const limit = Math.min(Number(sp.get("limit") ?? 200), 500);

  const supabase = getSupabaseServiceClient();
  let q = supabase
    // biome-ignore lint/suspicious/noExplicitAny: app_logs not in generated types
    .from("app_logs" as any)
    .select(
      "id, created_at, level, source, event, user_id, scene_id, shot_id, series_id, provider, model, duration_ms, status, error_message, inngest_run_id, trace_id, metadata",
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (level) q = q.eq("level", level);
  if (source) q = q.eq("source", source);
  if (userId) q = q.eq("user_id", userId);
  if (sceneId) q = q.eq("scene_id", sceneId);
  if (shotId) q = q.eq("shot_id", shotId);
  if (traceId) q = q.eq("trace_id", traceId);
  if (since) q = q.gt("created_at", since);
  // When filtering by trace_id we want chronological asc so the chain
  // reads top-to-bottom; otherwise default desc (newest first).
  if (traceId) q = q.order("created_at", { ascending: true });

  const { data, error } = await q;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ rows: data ?? [] });
}
