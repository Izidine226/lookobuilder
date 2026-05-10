"use server";

/**
 * Admin-side credit operations.
 *
 * Every action here calls `requireAdmin()` first — the gate is the
 * SECURITY boundary, not the form. Server actions are reachable from
 * any tab regardless of which page they're rendered on.
 *
 * Operations stay deliberately small:
 *   - Grant: positive amount to a target user with a free-text reason.
 *   - Refund: reverse one specific tx (works on `hold` or `debit`).
 *   - Adjust: arbitrary signed amount when neither maps cleanly (e.g.
 *     promo, support gesture).
 *
 * Lookup helpers (`searchUserByEmail`, `listRecentTransactions`) feed
 * the admin UI without exposing the service-role client to the browser.
 */

import { z } from "zod";
import { actionClient } from "@/lib/safe-action";
import { requireAdmin } from "@/lib/auth/admin";
import {
  grantCredits,
  refundHold,
  type CreditBalance,
  getCreditBalance,
} from "@/lib/credits/credit-service";
import { getSupabaseServiceClient } from "@/lib/inngest/supabase-service";
import { revalidatePath } from "next/cache";

const grantSchema = z.object({
  targetUserId: z.string().uuid(),
  credits: z.number().min(0.01).max(10_000),
  reason: z.string().min(3).max(200),
});

export const adminGrantCreditsAction = actionClient
  .schema(grantSchema)
  .action(async ({ parsedInput }) => {
    const admin = await requireAdmin();
    await grantCredits({
      user_id: parsedInput.targetUserId,
      credits: parsedInput.credits,
      reason: parsedInput.reason,
      metadata: {
        source: "admin_panel",
        granted_by_user_id: admin.id,
        granted_by_email: admin.email,
      },
    });
    revalidatePath("/admin/credits");
    return { ok: true };
  });

const refundSchema = z.object({
  txId: z.string().uuid(),
  reason: z.string().min(3).max(200),
});

export const adminRefundTxAction = actionClient
  .schema(refundSchema)
  .action(async ({ parsedInput }) => {
    const admin = await requireAdmin();
    const supabase = getSupabaseServiceClient();
    const { data: row, error } = await supabase
      // biome-ignore lint/suspicious/noExplicitAny: ledger types not regenerated
      .from("credit_transactions" as any)
      .select("id, user_id, kind")
      .eq("id", parsedInput.txId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const tx = row as any;
    if (!tx) throw new Error("Transaction introuvable.");
    if (tx.kind !== "hold" && tx.kind !== "debit") {
      throw new Error(
        `Seules les transactions 'hold' ou 'debit' peuvent être remboursées (kind='${tx.kind}').`,
      );
    }
    await refundHold({
      user_id: tx.user_id,
      hold_tx_id: tx.id,
      reason: parsedInput.reason,
      metadata: {
        source: "admin_panel",
        refunded_by_user_id: admin.id,
        refunded_by_email: admin.email,
      },
    });
    revalidatePath("/admin/credits");
    return { ok: true };
  });

const lookupSchema = z.object({
  email: z.string().email(),
});

export type AdminUserLookup = {
  user_id: string;
  email: string;
  balance: CreditBalance;
};

export const adminLookupUserAction = actionClient
  .schema(lookupSchema)
  .action(async ({ parsedInput }): Promise<AdminUserLookup | null> => {
    await requireAdmin();
    const supabase = getSupabaseServiceClient();
    // Supabase admin doesn't expose a search-by-email — listUsers + filter.
    const { data, error } = await supabase.auth.admin.listUsers({
      page: 1,
      perPage: 200,
    });
    if (error) throw new Error(`listUsers: ${error.message}`);
    const target = data.users.find(
      (u) => u.email?.toLowerCase() === parsedInput.email.toLowerCase(),
    );
    if (!target) return null;
    const balance = await getCreditBalance(target.id);
    return { user_id: target.id, email: target.email ?? "", balance };
  });
