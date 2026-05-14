/**
 * On-demand reconciliation endpoint.
 *
 * GET /api/sync-litellm-spend
 *   - protected by the same shared secret as the webhook (header
 *     `x-litellm-webhook-secret`) so a misconfigured cron can't
 *     accidentally hammer it from the public internet.
 *
 * Wire to a 1-minute cron (Inngest cron, Vercel cron, or just a
 * cron-style curl every minute) for steady reconciliation. The
 * function is idempotent — running it twice in quick succession
 * is safe.
 */

import { NextResponse, type NextRequest } from "next/server";
import { syncLiteLlmSpend } from "@/lib/credits/litellm-sync";

export async function GET(request: NextRequest) {
  const expected = process.env.LITELLM_WEBHOOK_SECRET;
  if (!expected) {
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  const provided = request.headers.get("x-litellm-webhook-secret");
  if (provided !== expected) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const result = await syncLiteLlmSpend();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
