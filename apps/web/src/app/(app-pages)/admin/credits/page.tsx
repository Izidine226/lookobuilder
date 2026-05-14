/**
 * Admin credit operations page.
 *
 * Server-component shell — calls `requireAdmin()` so unauthorised users
 * see the same generic 404 the rest of the app gives them (no info
 * leak about the page existing). Renders the interactive client form
 * with the latest 30 admin-tagged transactions for context.
 */

import { notFound } from 'next/navigation';
import { isAdmin } from '@/lib/auth/admin';
import { getSupabaseServiceClient } from '@/lib/inngest/supabase-service';
import { AdminCreditsClient } from './admin-credits-client';

type RecentRow = {
  id: string;
  created_at: string;
  user_id: string;
  kind: string;
  amount_credits: number;
  description: string | null;
  metadata: Record<string, unknown> | null;
};

export default async function AdminCreditsPage() {
  const { ok } = await isAdmin();
  if (!ok) notFound();

  const supabase = getSupabaseServiceClient();
  const { data: rowsRaw } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: ledger types not regenerated
    .from('credit_transactions' as any)
    .select('id, created_at, user_id, kind, amount_credits, description, metadata')
    .filter('metadata->>source', 'eq', 'admin_panel')
    .order('created_at', { ascending: false })
    .limit(30);
  const recent = (rowsRaw ?? []) as unknown as RecentRow[];

  return <AdminCreditsClient recent={recent} />;
}
