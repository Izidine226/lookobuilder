/**
 * Authenticated balance endpoint.
 *
 * GET /api/credits/balance
 *   - Reads the user from the cookie session.
 *   - Returns { balance, lifetime_granted, lifetime_spent, pending_holds }.
 *
 * The client-side balance widget polls this every 30s. Server components
 * can call `getCreditBalance(userId)` directly instead of going through
 * HTTP — see balance-rsc.ts.
 */

import { NextResponse } from "next/server";
import { createSupabaseClient } from "@/supabase-clients/server";
import { getCreditBalance } from "@/lib/credits/credit-service";

export async function GET() {
  const supabase = await createSupabaseClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const balance = await getCreditBalance(user.id);
    return NextResponse.json(balance);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "unknown" },
      { status: 500 },
    );
  }
}
