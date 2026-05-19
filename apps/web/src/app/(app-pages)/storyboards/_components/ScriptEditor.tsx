'use client';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  defaultScriptGenerator,
  MENTION_REGEX,
  type ScriptGenerator,
} from '../_domain/script-generator';
import type { Character, Location, Prop } from '../_domain/types';
import { ActionCostHint } from '../../_components/ActionCostHint';

interface ScriptEditorProps {
  value: string;
  onChange: (next: string) => void;
  characters: Character[];
  locations: Location[];
  props: Prop[];
  scriptGenerator?: ScriptGenerator;
}

/**
 * Script editor with a "mirror" overlay: the textarea itself is transparent
 * but a div behind it renders the same text with colored mention pills,
 * so the highlights appear inline while the user keeps typing natively.
 */
export function ScriptEditor({
  value,
  onChange,
  characters,
  locations,
  props,
  scriptGenerator = defaultScriptGenerator,
}: ScriptEditorProps) {
  const [isGenerating, setIsGenerating] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const mentionLabels = {
    locations: locations.map((_, i) => `Lieu ${i + 1}`),
    characters: characters.map((_, i) => `Personnage ${i + 1}`),
    props: props.map((_, i) => `Objet ${i + 1}`),
  };

  const handleGenerate = async () => {
    setIsGenerating(true);
    try {
      const next = await scriptGenerator.generate({
        seed: value || undefined,
        characters,
        locations,
        props,
        mentionLabels,
      });
      onChange(next);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Génération échouée');
    } finally {
      setIsGenerating(false);
    }
  };

  // Keep the backdrop scrolled in sync with the textarea.
  const syncScroll = () => {
    if (overlayRef.current && textareaRef.current) {
      overlayRef.current.scrollTop = textareaRef.current.scrollTop;
      overlayRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
  };

  const totalRefs =
    locations.length + characters.length + props.length;

  return (
    <div className="flex h-full flex-col gap-2">
      {/* Toolbar */}
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
          {totalRefs === 0 ? (
            <span>Ajoutez des références pour activer les mentions.</span>
          ) : (
            <>
              <span>Mentions disponibles :</span>
              {locations.length > 0 && (
                <MentionChip label={`@Lieu 1…${locations.length}`} />
              )}
              {characters.length > 0 && (
                <MentionChip label={`@Personnage 1…${characters.length}`} />
              )}
              {props.length > 0 && (
                <MentionChip label={`@Objet 1…${props.length}`} />
              )}
            </>
          )}
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleGenerate}
          disabled={isGenerating || totalRefs === 0}
          title={
            totalRefs === 0
              ? 'Ajoutez au moins une référence pour générer'
              : 'Générer un script qui utilise vos références'
          }
        >
          {isGenerating ? (
            <>
              <Spinner className="mr-1.5 size-3.5" /> Génération…
            </>
          ) : (
            <>
              <Sparkles className="mr-1.5 size-3.5" /> Générer avec l&apos;IA
            </>
          )}
          <ActionCostHint feature="generate_script" />
        </Button>
      </div>

      {/* Mirrored textarea */}
      <div className="relative flex-1 overflow-hidden rounded-md border bg-background focus-within:ring-2 focus-within:ring-ring">
        {/* Highlight backdrop */}
        <div
          ref={overlayRef}
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-0 overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-sm leading-relaxed',
          )}
        >
          {renderHighlighted(value)}
          {/* Trailing space so the last-line caret keeps alignment */}
          {'\u200b'}
        </div>

        {/* Invisible-text textarea sits on top */}
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onScroll={syncScroll}
          placeholder="Marie entre dans @Lieu 1, regarde autour d'elle…"
          spellCheck={false}
          className={cn(
            'absolute inset-0 w-full resize-none border-0 bg-transparent px-3 py-2 font-mono text-sm leading-relaxed text-transparent caret-foreground outline-none',
            'selection:bg-primary/30 selection:text-transparent',
            'placeholder:text-muted-foreground',
          )}
        />
      </div>

      <p className="shrink-0 text-[11px] text-muted-foreground">
        Tapez <code className="rounded bg-muted px-1">@</code> suivi du label
        (ex. <code className="rounded bg-muted px-1">@Personnage 1</code>) pour
        référencer une image dans le script.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Transform raw text into nodes with highlighted mention pills. */
function renderHighlighted(text: string): React.ReactNode[] {
  if (!text) return [];
  const parts: React.ReactNode[] = [];
  // Fresh regex each call — /g keeps lastIndex between calls otherwise.
  const regex = new RegExp(MENTION_REGEX.source, MENTION_REGEX.flags);
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <span key={`t-${key++}`} className="text-foreground">
          {text.slice(lastIndex, match.index)}
        </span>,
      );
    }
    const [full, kind] = match;
    parts.push(
      <span
        key={`m-${key++}`}
        className={cn(
          'rounded-sm px-0.5 font-medium',
          kind === 'Lieu' && 'bg-amber-500/25 text-amber-200',
          kind === 'Personnage' && 'bg-sky-500/25 text-sky-200',
          kind === 'Objet' && 'bg-emerald-500/25 text-emerald-200',
        )}
      >
        {full}
      </span>,
    );
    lastIndex = match.index + full.length;
  }
  if (lastIndex < text.length) {
    parts.push(
      <span key={`t-${key++}`} className="text-foreground">
        {text.slice(lastIndex)}
      </span>,
    );
  }
  return parts;
}

function MentionChip({ label }: { label: string }) {
  return (
    <code className="rounded bg-muted px-1 py-0.5 text-[10px] text-foreground/80">
      {label}
    </code>
  );
}
