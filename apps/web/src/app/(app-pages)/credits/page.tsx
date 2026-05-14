/**
 * Credits & transaction history.
 *
 * Server component — reads the ledger as the user (so RLS gates them
 * to their own rows) and renders a static table. No mutations from
 * here yet; top-up will land here when Stripe is wired.
 */

import { Coins, TrendingDown, TrendingUp } from 'lucide-react';
import { getCachedLoggedInVerifiedSupabaseUser } from '@/rsc-data/supabase';
import { getCreditBalance } from '@/lib/credits/credit-service';
import { creditsToUsd } from '@/lib/credits/markup';
import { createSupabaseClient } from '@/supabase-clients/server';

type LedgerRow = {
  id: string;
  created_at: string;
  kind: 'grant' | 'hold' | 'commit' | 'refund' | 'debit';
  amount_credits: number;
  provider: string | null;
  model: string | null;
  description: string | null;
  ref_kind: string | null;
};

const KIND_LABEL: Record<LedgerRow['kind'], string> = {
  grant: 'Recharge',
  hold: 'Réservation',
  commit: 'Confirmé',
  refund: 'Remboursement',
  debit: 'Débit',
};

const KIND_COLOR: Record<LedgerRow['kind'], string> = {
  grant: 'text-emerald-600 dark:text-emerald-400',
  hold: 'text-amber-600 dark:text-amber-400',
  commit: 'text-muted-foreground',
  refund: 'text-emerald-600 dark:text-emerald-400',
  debit: 'text-rose-600 dark:text-rose-400',
};

function formatAmount(n: number): string {
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  return `${sign}${Math.abs(n).toFixed(2)}`;
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}

export default async function CreditsPage() {
  const { user } = await getCachedLoggedInVerifiedSupabaseUser();
  const balance = await getCreditBalance(user.id);

  const supabase = await createSupabaseClient();
  const { data: rowsRaw } = await supabase
    // biome-ignore lint/suspicious/noExplicitAny: ledger types not regenerated
    .from('credit_transactions' as any)
    .select(
      'id, created_at, kind, amount_credits, provider, model, description, ref_kind',
    )
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(100);
  const rows = (rowsRaw ?? []) as unknown as LedgerRow[];

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <header>
        <h1 className="text-2xl font-semibold">Mes crédits</h1>
        <p className="text-sm text-muted-foreground">
          Historique de tes recharges et débits. 1 crédit = 0,01 $ (prix
          de vente).
        </p>
      </header>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border bg-card p-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Coins className="h-4 w-4" /> Solde actuel
          </div>
          <div className="mt-2 font-mono text-2xl tabular-nums">
            {balance.balance.toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            ≈ {creditsToUsd(balance.balance).toFixed(2)} $
          </div>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <TrendingUp className="h-4 w-4" /> Total reçu
          </div>
          <div className="mt-2 font-mono text-2xl tabular-nums">
            {balance.lifetime_granted.toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            depuis l'inscription
          </div>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <TrendingDown className="h-4 w-4" /> Total dépensé
          </div>
          <div className="mt-2 font-mono text-2xl tabular-nums">
            {balance.lifetime_spent.toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {balance.pending_holds > 0
              ? `dont ${balance.pending_holds.toFixed(2)} en attente`
              : 'aucune réservation en cours'}
          </div>
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Historique</h2>
        {rows.length === 0 ? (
          <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
            Aucune transaction pour le moment.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 font-medium">Description</th>
                  <th className="px-3 py-2 font-medium">Modèle</th>
                  <th className="px-3 py-2 text-right font-medium">Crédits</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-t">
                    <td className="px-3 py-2 text-muted-foreground tabular-nums">
                      {formatDate(row.created_at)}
                    </td>
                    <td className={`px-3 py-2 ${KIND_COLOR[row.kind]}`}>
                      {KIND_LABEL[row.kind] ?? row.kind}
                    </td>
                    <td className="px-3 py-2">
                      {row.description ?? '—'}
                      {row.ref_kind && row.ref_kind !== 'manual' && (
                        <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                          {row.ref_kind}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">
                      {row.model ?? '—'}
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono tabular-nums ${KIND_COLOR[row.kind]}`}
                    >
                      {formatAmount(Number(row.amount_credits))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
