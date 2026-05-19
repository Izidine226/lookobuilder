'use client';

/**
 * Inline credit cost hint for action buttons.
 *
 * Renders ` · 1 cr` (or ` · 1-3 cr` for ranges) after the button label
 * so the user sees the credit cost BEFORE clicking. Static per-feature
 * label — no live token math, matches the pattern used by Runway, Suno,
 * Krea etc.
 *
 * The displayed `maxCredits` is enforced server-side via the same
 * `FEATURE_COST` table that drives the `max_tokens` cap on the gateway
 * call — what you see is the worst case you can be charged.
 */

import {
  FEATURE_COST,
  formatCostLabel,
} from '@/lib/credits/text-cost-estimator';

export function ActionCostHint({
  feature,
  /** Render "N cr" alone without the leading dot. */
  bare,
}: {
  feature: keyof typeof FEATURE_COST | string;
  bare?: boolean;
}) {
  const label = formatCostLabel(feature);
  return (
    <span
      className="ml-1 text-[0.85em] font-normal opacity-70"
      title={`Coût estimé pour cette action (plafonné côté serveur)`}
    >
      {bare ? label : `· ${label}`}
    </span>
  );
}
