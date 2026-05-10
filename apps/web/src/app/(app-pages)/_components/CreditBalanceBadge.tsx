'use client';

/**
 * Always-visible credit balance chip.
 *
 * Shows the current balance + a click-through to the transactions page.
 * Polls every 30s — light enough on the wire (one balance row), enough
 * to feel live as Inngest workers commit/refund holds.
 */

import { Coins } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

type Balance = {
  balance: number;
  lifetime_granted: number;
  lifetime_spent: number;
  pending_holds: number;
};

const POLL_MS = 30_000;

export function CreditBalanceBadge({
  initialBalance,
}: {
  initialBalance?: Balance;
}) {
  const [balance, setBalance] = useState<Balance | null>(initialBalance ?? null);
  const [loading, setLoading] = useState(!initialBalance);

  useEffect(() => {
    let cancelled = false;

    async function fetchBalance() {
      try {
        const res = await fetch('/api/credits/balance');
        if (!res.ok) return;
        const data = (await res.json()) as Balance;
        if (!cancelled) {
          setBalance(data);
          setLoading(false);
        }
      } catch {
        // Silent — keep showing the last known value.
      }
    }

    fetchBalance();
    const interval = setInterval(fetchBalance, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  const display = balance?.balance ?? 0;
  const pending = balance?.pending_holds ?? 0;
  const lowBalance = display < 10;

  return (
    <Link
      href="/credits"
      className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-accent ${
        lowBalance
          ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
          : 'border-border text-foreground'
      }`}
      title={
        balance
          ? `Solde : ${display.toFixed(2)} crédits${
              pending > 0 ? ` (${pending.toFixed(2)} en attente)` : ''
            }`
          : 'Chargement…'
      }
    >
      <Coins className="h-4 w-4 shrink-0" />
      <span className="font-mono tabular-nums">
        {loading ? '—' : display.toFixed(2)}
      </span>
      {pending > 0 && (
        <span className="text-xs text-muted-foreground">
          (-{pending.toFixed(0)})
        </span>
      )}
    </Link>
  );
}
