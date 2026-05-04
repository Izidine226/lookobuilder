'use client';

import { useEffect, useRef } from 'react';

interface PollOptions {
  /** When false, the loop is stopped and the next tick is cancelled. */
  enabled: boolean;
  /** Called on each tick. Throwing rejects the promise → onError. */
  onTick: () => Promise<void>;
  /** Called if onTick throws. */
  onError?: (err: unknown) => void;
  /** First delay before the very first tick. Default 3000ms. */
  initialDelayMs?: number;
  /** Cap on the delay. Default 30000ms. */
  maxDelayMs?: number;
  /** Multiplier applied between ticks. Default 1.5. */
  factor?: number;
}

/**
 * Exponential-backoff poller. Replaces fixed 6s intervals — keeps active jobs
 * responsive (3s first tick) while drastically lowering load for slow ones
 * (caps at 30s). The backoff resets every time `enabled` flips back on.
 */
export function usePollWithBackoff({
  enabled,
  onTick,
  onError,
  initialDelayMs = 3_000,
  maxDelayMs = 30_000,
  factor = 1.5,
}: PollOptions) {
  const onTickRef = useRef(onTick);
  const onErrorRef = useRef(onError);
  onTickRef.current = onTick;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let delay = initialDelayMs;

    const schedule = () => {
      if (cancelled) return;
      timer = setTimeout(async () => {
        if (cancelled) return;
        try {
          await onTickRef.current();
        } catch (err) {
          onErrorRef.current?.(err);
        }
        delay = Math.min(Math.round(delay * factor), maxDelayMs);
        schedule();
      }, delay);
    };

    schedule();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [enabled, initialDelayMs, maxDelayMs, factor]);
}
