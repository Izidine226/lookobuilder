'use client';

/**
 * Always-visible credit balance chip.
 *
 * Polling cadence:
 *   - 5s when the tab is focused — gateway debits land via the LiteLLM
 *     webhook within ~1s of the LLM call, so 5s feels "live" without
 *     hammering Supabase.
 *   - 60s when the tab is blurred — saves bandwidth on background tabs.
 *   - Immediate refetch on `visibilitychange` / `focus` so coming back
 *     to the tab shows the up-to-date balance without waiting for the
 *     next tick.
 *   - Immediate refetch on a `looko:credits-changed` window event —
 *     any client component that just triggered a debit can dispatch
 *     this to force a refresh without waiting for the poll.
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

const POLL_MS_FOCUSED = 5_000;
const POLL_MS_BLURRED = 60_000;

/** Dispatch from anywhere on the client to nudge the badge to refetch. */
export function notifyCreditsChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('looko:credits-changed'));
  }
}

export function CreditBalanceBadge({
  initialBalance,
}: {
  initialBalance?: Balance;
}) {
  const [balance, setBalance] = useState<Balance | null>(initialBalance ?? null);
  const [loading, setLoading] = useState(!initialBalance);

  useEffect(() => {
    let cancelled = false;
    let interval: ReturnType<typeof setInterval> | null = null;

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

    function scheduleNext() {
      if (interval) clearInterval(interval);
      const ms = document.visibilityState === 'visible'
        ? POLL_MS_FOCUSED
        : POLL_MS_BLURRED;
      interval = setInterval(fetchBalance, ms);
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'visible') {
        fetchBalance();
      }
      scheduleNext();
    }

    fetchBalance();
    scheduleNext();

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', fetchBalance);
    window.addEventListener('looko:credits-changed', fetchBalance);

    return () => {
      cancelled = true;
      if (interval) clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', fetchBalance);
      window.removeEventListener('looko:credits-changed', fetchBalance);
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
