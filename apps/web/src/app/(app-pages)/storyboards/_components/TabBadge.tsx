import { cn } from '@/lib/utils';

interface TabBadgeProps {
  count: number;
  /** Optional denominator — renders "count/total" instead of just "count". */
  total?: number;
  /** Emphasize the badge when it carries meaningful state (e.g. variants generated). */
  highlight?: boolean;
}

/**
 * Compact count badge shown inside TabsTrigger labels.
 * Extracted so every tabbed surface in the storyboard feature renders it identically.
 */
export function TabBadge({ count, total, highlight }: TabBadgeProps) {
  if (!count && !total) return null;
  return (
    <span
      className={cn(
        'ml-0.5 rounded px-1 text-[10px] tabular-nums',
        highlight ? 'bg-primary text-primary-foreground' : 'bg-muted',
      )}
    >
      {total ? `${count}/${total}` : count}
    </span>
  );
}
