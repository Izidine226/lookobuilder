'use client';

import { cn } from '@/lib/utils';
import { MessageCircle, MessageCircleOff } from 'lucide-react';

/**
 * Two-mode picker for dialogue generation during story decomposition / extension.
 *
 * - Auto : the LLM writes the dialogues at the same time as the action.
 * - Expert : the LLM writes only the action; the user fills in dialogues
 *   manually scene-by-scene (or via the per-scene "Générer" button).
 */
export function DialogueModeToggle({
  autoDialogues,
  onChange,
}: {
  autoDialogues: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">Mode dialogue</p>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onChange(true)}
          className={cn(
            'flex items-start gap-2 rounded-md border px-3 py-2 text-left text-xs transition',
            autoDialogues
              ? 'border-primary bg-primary/5 ring-2 ring-primary/30'
              : 'border-border hover:border-muted-foreground/40',
          )}
        >
          <MessageCircle className="mt-0.5 size-4 shrink-0 text-primary" />
          <div>
            <div className="font-medium">Auto</div>
            <div className="text-muted-foreground">
              L'IA écrit aussi les dialogues
            </div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => onChange(false)}
          className={cn(
            'flex items-start gap-2 rounded-md border px-3 py-2 text-left text-xs transition',
            !autoDialogues
              ? 'border-primary bg-primary/5 ring-2 ring-primary/30'
              : 'border-border hover:border-muted-foreground/40',
          )}
        >
          <MessageCircleOff className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div>
            <div className="font-medium">Expert</div>
            <div className="text-muted-foreground">
              J'écrirai les dialogues moi-même
            </div>
          </div>
        </button>
      </div>
    </div>
  );
}
