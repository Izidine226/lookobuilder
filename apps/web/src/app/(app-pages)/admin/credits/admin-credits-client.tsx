'use client';

/**
 * Admin credit operations — interactive client side.
 *
 * Three flows:
 *   1. Look up a user by email → shows their balance & user_id.
 *   2. Grant N credits to a user_id with a free-text reason.
 *   3. Refund a transaction by its id (hold or debit) with a reason.
 *
 * Auth is enforced server-side in every action; this UI just collects
 * input. A non-admin who somehow loads this page would 404.
 */

import { useState } from 'react';
import { useAction } from 'next-safe-action/hooks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  adminGrantCreditsAction,
  adminLookupUserAction,
  adminRefundTxAction,
  type AdminUserLookup,
} from '@/data/admin/credits-admin';

type RecentRow = {
  id: string;
  created_at: string;
  user_id: string;
  kind: string;
  amount_credits: number;
  description: string | null;
  metadata: Record<string, unknown> | null;
};

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}

function StatusLine({ status, error, success }: {
  status: string;
  error?: string | null;
  success?: string | null;
}) {
  if (status === 'executing') return <p className="text-xs text-muted-foreground">…</p>;
  if (error) return <p className="text-xs text-rose-600">{error}</p>;
  if (success) return <p className="text-xs text-emerald-600">{success}</p>;
  return null;
}

export function AdminCreditsClient({ recent }: { recent: RecentRow[] }) {
  // ─── Lookup ─────────────────────────────────────────────────────────
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupResult, setLookupResult] = useState<AdminUserLookup | null | undefined>(
    undefined,
  );
  const lookup = useAction(adminLookupUserAction, {
    onSuccess: ({ data }) => setLookupResult(data ?? null),
  });

  // ─── Grant ──────────────────────────────────────────────────────────
  const [grantUserId, setGrantUserId] = useState('');
  const [grantAmount, setGrantAmount] = useState('100');
  const [grantReason, setGrantReason] = useState('');
  const [grantDone, setGrantDone] = useState<string | null>(null);
  const grant = useAction(adminGrantCreditsAction, {
    onSuccess: () => {
      setGrantDone(`+${grantAmount} crédits accordés.`);
      setGrantAmount('100');
      setGrantReason('');
    },
  });

  // ─── Refund ─────────────────────────────────────────────────────────
  const [refundTxId, setRefundTxId] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundDone, setRefundDone] = useState<string | null>(null);
  const refund = useAction(adminRefundTxAction, {
    onSuccess: () => {
      setRefundDone('Transaction remboursée.');
      setRefundTxId('');
      setRefundReason('');
    },
  });

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <header>
        <h1 className="text-2xl font-semibold">Admin · Crédits</h1>
        <p className="text-sm text-muted-foreground">
          Recherche un utilisateur, accorde des crédits ou rembourse une
          transaction. Toutes les opérations sont tracées dans le ledger
          avec ton identité.
        </p>
      </header>

      {/* Lookup */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">1. Trouver un utilisateur</CardTitle>
          <CardDescription>
            Recherche par email. Renvoie son user_id et son solde — copie
            le user_id dans le formulaire ci-dessous pour grant.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              setLookupResult(undefined);
              lookup.execute({ email: lookupEmail.trim() });
            }}
          >
            <div className="flex-1 min-w-64">
              <label className="text-xs text-muted-foreground">Email</label>
              <Input
                type="email"
                value={lookupEmail}
                onChange={(e) => setLookupEmail(e.target.value)}
                placeholder="user@example.com"
                required
              />
            </div>
            <Button type="submit" disabled={lookup.status === 'executing'}>
              {lookup.status === 'executing' ? 'Recherche…' : 'Rechercher'}
            </Button>
          </form>
          {lookup.result.serverError && (
            <p className="mt-2 text-xs text-rose-600">{lookup.result.serverError}</p>
          )}
          {lookupResult === null && (
            <p className="mt-3 text-sm text-amber-600">Aucun utilisateur trouvé.</p>
          )}
          {lookupResult && (
            <div className="mt-3 space-y-1 rounded-md border bg-muted/30 p-3 text-sm">
              <div>
                <span className="text-muted-foreground">user_id :</span>{' '}
                <code className="font-mono">{lookupResult.user_id}</code>
              </div>
              <div className="flex gap-4">
                <span>
                  <span className="text-muted-foreground">Solde :</span>{' '}
                  <strong>{lookupResult.balance.balance.toFixed(2)} cr</strong>
                </span>
                <span className="text-muted-foreground">
                  Reçu : {lookupResult.balance.lifetime_granted.toFixed(2)} ·
                  Dépensé : {lookupResult.balance.lifetime_spent.toFixed(2)} ·
                  En attente : {lookupResult.balance.pending_holds.toFixed(2)}
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => setGrantUserId(lookupResult.user_id)}
                type="button"
              >
                → Pré-remplir pour grant
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Grant */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">2. Accorder des crédits</CardTitle>
          <CardDescription>
            Crédite immédiatement le solde du user. Apparaît comme un
            “grant” avec ton email dans la metadata.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr_3fr_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              setGrantDone(null);
              grant.execute({
                targetUserId: grantUserId.trim(),
                credits: Number(grantAmount),
                reason: grantReason.trim(),
              });
            }}
          >
            <div>
              <label className="text-xs text-muted-foreground">user_id</label>
              <Input
                value={grantUserId}
                onChange={(e) => setGrantUserId(e.target.value)}
                placeholder="00000000-0000-0000-0000-000000000000"
                required
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Crédits</label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                max="10000"
                value={grantAmount}
                onChange={(e) => setGrantAmount(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Raison</label>
              <Input
                value={grantReason}
                onChange={(e) => setGrantReason(e.target.value)}
                placeholder="Compensation #LOOKO-1234"
                required
                minLength={3}
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={grant.status === 'executing'}>
                {grant.status === 'executing' ? '…' : 'Créditer'}
              </Button>
            </div>
          </form>
          <StatusLine
            status={grant.status}
            error={grant.result.serverError}
            success={grantDone}
          />
        </CardContent>
      </Card>

      {/* Refund */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">3. Rembourser une transaction</CardTitle>
          <CardDescription>
            Saisis l'id d'un row <code>hold</code> ou <code>debit</code>.
            Insère un row <code>refund</code> du même montant, lié au tx
            d'origine via <code>parent_tx_id</code>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_3fr_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              setRefundDone(null);
              refund.execute({
                txId: refundTxId.trim(),
                reason: refundReason.trim(),
              });
            }}
          >
            <div>
              <label className="text-xs text-muted-foreground">Transaction id</label>
              <Input
                value={refundTxId}
                onChange={(e) => setRefundTxId(e.target.value)}
                placeholder="tx uuid"
                required
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Raison</label>
              <Input
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Plainte support, doublon, …"
                required
                minLength={3}
              />
            </div>
            <div className="flex items-end">
              <Button
                type="submit"
                variant="outline"
                disabled={refund.status === 'executing'}
              >
                {refund.status === 'executing' ? '…' : 'Rembourser'}
              </Button>
            </div>
          </form>
          <StatusLine
            status={refund.status}
            error={refund.result.serverError}
            success={refundDone}
          />
        </CardContent>
      </Card>

      {/* Recent admin actions */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dernières opérations admin</CardTitle>
          <CardDescription>
            30 derniers rows tagués <code>source: admin_panel</code>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune opération admin pour l'instant.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Bénéficiaire</th>
                    <th className="px-3 py-2 text-right">Crédits</th>
                    <th className="px-3 py-2">Raison</th>
                    <th className="px-3 py-2">Par</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((r) => {
                    const by =
                      // biome-ignore lint/suspicious/noExplicitAny: free-form jsonb
                      ((r.metadata as any)?.granted_by_email as string) ??
                      ((r.metadata as any)?.refunded_by_email as string) ??
                      '—';
                    return (
                      <tr key={r.id} className="border-t">
                        <td className="px-3 py-2 text-muted-foreground">
                          {formatDate(r.created_at)}
                        </td>
                        <td className="px-3 py-2 capitalize">{r.kind}</td>
                        <td className="px-3 py-2 font-mono text-xs">
                          {r.user_id.slice(0, 8)}…
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {Number(r.amount_credits).toFixed(2)}
                        </td>
                        <td className="px-3 py-2">{r.description ?? '—'}</td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{by}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
