'use client';

import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { MapPin, User } from 'lucide-react';
import Image from 'next/image';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type TextareaHTMLAttributes,
} from 'react';

export interface MentionOption {
  id: string;
  name: string;
  imageUrl?: string | null;
  kind: 'character' | 'location';
}

interface MentionTextareaProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value'> {
  value: string;
  onChange: (next: string) => void;
  options: MentionOption[];
}

/**
 * Textarea that supports `@` autocomplete against a list of project assets.
 *
 * Behaviour mirrors familiar mention UX (Slack, GitHub, Linear) :
 *   - Type `@` (after a space, newline, or at start) to open the popover.
 *   - Type to filter (case-insensitive, prefix match).
 *   - ↑/↓ to navigate, Enter to insert, Escape to dismiss.
 *   - Click on a row to insert.
 *
 * The inserted text is `@<name> ` (with trailing space). The Omni compiler
 * downstream resolves `@Marie` against the catalog and rewrites it as
 * `<<<element_N>>>` automatically — no dual format to maintain.
 */
export const MentionTextarea = forwardRef<HTMLTextAreaElement, MentionTextareaProps>(
  ({ value, onChange, options, onKeyDown, ...rest }, forwardedRef) => {
    const innerRef = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(forwardedRef, () => innerRef.current!, []);

    const [mentionStart, setMentionStart] = useState<number | null>(null);
    const [mentionQuery, setMentionQuery] = useState('');
    const [activeIdx, setActiveIdx] = useState(0);

    const filtered =
      mentionStart !== null
        ? options.filter((o) =>
            o.name.toLowerCase().includes(mentionQuery.toLowerCase()),
          )
        : [];

    // Reset cursor in active list when query changes.
    useEffect(() => {
      setActiveIdx(0);
    }, [mentionQuery, mentionStart]);

    const detectMention = (text: string, cursor: number) => {
      const lastAt = text.lastIndexOf('@', cursor - 1);
      if (lastAt === -1) {
        setMentionStart(null);
        return;
      }
      // The chunk between `@` and the cursor must not contain whitespace —
      // that's our "currently typing the mention" criterion.
      const between = text.slice(lastAt + 1, cursor);
      if (/\s/.test(between)) {
        setMentionStart(null);
        return;
      }
      // `@` must be preceded by start-of-text, whitespace, or a punctuation
      // we accept (e.g. "(@") — otherwise we treat it as part of a word.
      const charBefore = lastAt > 0 ? text[lastAt - 1] : null;
      if (charBefore && !/[\s(\[{,;:!?\-—]/.test(charBefore)) {
        setMentionStart(null);
        return;
      }
      setMentionStart(lastAt);
      setMentionQuery(between);
    };

    const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      onChange(e.target.value);
      detectMention(e.target.value, e.target.selectionStart ?? 0);
    };

    const insertMention = (option: MentionOption) => {
      if (mentionStart === null) return;
      const cursor = innerRef.current?.selectionStart ?? value.length;
      const before = value.slice(0, mentionStart);
      const after = value.slice(cursor);
      const insertion = `@${option.name} `;
      const next = before + insertion + after;
      onChange(next);
      setMentionStart(null);
      setMentionQuery('');
      // Restore caret right after the insertion + trailing space.
      const caret = before.length + insertion.length;
      requestAnimationFrame(() => {
        const el = innerRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(caret, caret);
        }
      });
    };

    const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
      // Delegate to parent first (so save shortcuts etc. still work).
      onKeyDown?.(e);
      if (e.defaultPrevented) return;
      if (mentionStart === null || filtered.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => Math.min(i + 1, filtered.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => Math.max(i - 1, 0));
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        const target = filtered[activeIdx];
        if (target) {
          e.preventDefault();
          insertMention(target);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setMentionStart(null);
      }
    };

    return (
      <div className="relative">
        <Textarea
          ref={innerRef}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          {...rest}
        />
        {mentionStart !== null && filtered.length > 0 && (
          <div
            className={cn(
              'absolute bottom-full left-0 z-50 mb-1 max-h-56 w-72 overflow-y-auto',
              'rounded-md border bg-popover shadow-lg',
            )}
            // Prevent textarea blur on click inside the popover.
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className="border-b px-2 py-1 text-[10px] uppercase tracking-wide text-muted-foreground">
              {filtered.length} résultat{filtered.length > 1 ? 's' : ''}
              {mentionQuery && (
                <span className="ml-1 normal-case text-muted-foreground/70">
                  pour « {mentionQuery} »
                </span>
              )}
            </div>
            <ul>
              {filtered.map((o, i) => (
                <li key={`${o.kind}-${o.id}`}>
                  <button
                    type="button"
                    onClick={() => insertMention(o)}
                    onMouseEnter={() => setActiveIdx(i)}
                    className={cn(
                      'flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm transition',
                      i === activeIdx
                        ? 'bg-accent text-accent-foreground'
                        : 'hover:bg-accent/50',
                    )}
                  >
                    {o.imageUrl ? (
                      <Image
                        src={o.imageUrl}
                        alt={o.name}
                        width={28}
                        height={28}
                        className="size-7 shrink-0 rounded object-cover"
                        unoptimized
                      />
                    ) : (
                      <div className="flex size-7 shrink-0 items-center justify-center rounded bg-muted text-muted-foreground">
                        {o.kind === 'character' ? (
                          <User className="size-3.5" />
                        ) : (
                          <MapPin className="size-3.5" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{o.name}</p>
                    </div>
                    <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[9px] uppercase text-muted-foreground">
                      {o.kind === 'character' ? 'perso' : 'lieu'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="border-t px-2 py-1 text-[10px] text-muted-foreground">
              ↑↓ naviguer · ↵ insérer · esc annuler
            </div>
          </div>
        )}
      </div>
    );
  },
);

MentionTextarea.displayName = 'MentionTextarea';
