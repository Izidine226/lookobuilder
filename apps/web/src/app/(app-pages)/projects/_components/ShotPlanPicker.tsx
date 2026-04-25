'use client';

import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Camera } from 'lucide-react';
import { type RefObject } from 'react';
import { shotPlanPresets, type ShotPlanPreset } from '../_domain/shot-plan-presets';

interface ShotPlanPickerProps {
  /** Ref to the textarea we operate on. */
  targetRef: RefObject<HTMLTextAreaElement | null>;
  /** Current text — the parent owns the state. */
  value: string;
  /** Setter — receives the new text after insertion. */
  onChange: (next: string) => void;
}

/**
 * Inline shot-plan picker: select a passage in the bound textarea (or place
 * the cursor on a line), click a preset, the tag (e.g. [GP]) is inserted at
 * the start of the line. If a selection spans multiple lines, the tag is
 * inserted before EACH line — handy to tag a whole beat block at once.
 *
 * Pure UI side-effect on the textarea — no LLM call here. The tags become
 * hints the sequencer / video generator can read later.
 */
export function ShotPlanPicker({
  targetRef,
  value,
  onChange,
}: ShotPlanPickerProps) {
  const apply = (preset: ShotPlanPreset) => {
    const ta = targetRef.current;
    if (!ta) return;

    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? start;

    // Normalize selection to whole lines so the tag stays at line start.
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const selEndLineEnd =
      end === start
        ? lineStart // no selection → just current line
        : Math.max(end - 1, lineStart);

    const before = value.slice(0, lineStart);
    const middle = value.slice(lineStart, selEndLineEnd === lineStart ? lineStart : end);
    const after = value.slice(selEndLineEnd === lineStart ? lineStart : end);

    const tag = `[${preset.tag}] `;

    let next: string;
    if (start === end) {
      // No selection: insert at start of current line.
      const cur = value.slice(lineStart);
      const eol = cur.indexOf('\n');
      const lineEnd = eol === -1 ? value.length : lineStart + eol;
      next =
        before +
        tag +
        value.slice(lineStart, lineEnd) +
        value.slice(lineEnd);
    } else {
      // Selection: prepend tag on every line in the selected block.
      const block = middle;
      const tagged = block
        .split('\n')
        .map((ln) => (ln.trim().length > 0 ? `${tag}${ln}` : ln))
        .join('\n');
      next = before + tagged + after;
    }

    onChange(next);

    // Restore focus + caret right after the inserted tag for fast chaining.
    requestAnimationFrame(() => {
      ta.focus();
      const newCaret = lineStart + tag.length;
      ta.setSelectionRange(newCaret, newCaret);
    });
  };

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex items-center gap-1.5">
        <Camera className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
          Plan&nbsp;:
        </span>
        <div className="flex flex-wrap gap-1">
          {shotPlanPresets.map((p) => {
            const Icon = p.icon;
            return (
              <Tooltip key={p.id}>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => apply(p)}
                    className="h-7 gap-1 px-2 text-[11px]"
                  >
                    <Icon className="size-3" />
                    <span className="font-mono text-[10px] tabular-nums opacity-60">
                      {p.tag}
                    </span>
                    <span>{p.label}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-[240px] text-xs">
                  <div className="font-medium">
                    {p.label}{' '}
                    <span className="opacity-60">({p.abbr})</span>
                  </div>
                  <div className="text-muted-foreground">{p.prompt}</div>
                </TooltipContent>
              </Tooltip>
            );
          })}
        </div>
      </div>
    </TooltipProvider>
  );
}
