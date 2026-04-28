'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { translatePromptAction } from '@/data/user/scenes';
import { cn } from '@/lib/utils';
import { AlertTriangle, Check, Copy, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { OmniCompileResult } from '../_domain/omni-compiler';

/** Debounce (ms) before re-translating after the source prompt changes.
 *  Prevents one Gemini call per keystroke while still keeping the EN view
 *  in sync within ~2 seconds of edits stopping. */
const AUTO_TRANSLATE_DEBOUNCE_MS = 1500;

/**
 * Live preview of what the providers (Nano Banana / Kling) actually receive
 * for this scene. The Omni compiler runs upstream (FR), then this panel
 * auto-translates to English (debounced) — that's the prompt that ships.
 */
export function OmniPromptPanel({
  result,
}: {
  result: OmniCompileResult;
}) {
  const [copied, setCopied] = useState(false);
  const [translatedPrompt, setTranslatedPrompt] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Auto-translate on every FR source change, debounced. The translator is
  // a server action so the API key stays server-side; the result is cached
  // in `translatedPrompt` until the next source mutation.
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!result.prompt) {
      setTranslatedPrompt(null);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      setIsTranslating(true);
      try {
        const res = await translatePromptAction({ text: result.prompt });
        if (res?.serverError) {
          toast.error(res.serverError);
          return;
        }
        const translated = res?.data?.translated?.trim() ?? '';
        if (translated) setTranslatedPrompt(translated);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : 'Traduction échouée',
        );
      } finally {
        setIsTranslating(false);
      }
    }, AUTO_TRANSLATE_DEBOUNCE_MS);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [result.prompt]);

  const copy = async () => {
    if (!translatedPrompt) return;
    try {
      await navigator.clipboard.writeText(translatedPrompt);
      setCopied(true);
      toast.success('Prompt copié');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Impossible de copier');
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Sparkles className="size-4 text-primary" /> Prompt Kling Omni
            {isTranslating && <Spinner className="size-3 text-muted-foreground" />}
          </CardTitle>
          <p className="text-[11px] text-muted-foreground">
            Ce qui PART aux providers (Nano Banana / Kling) — auto-traduit
            en anglais. Personnages → <code>&lt;&lt;&lt;element_N&gt;&gt;&gt;</code>,
            photos → <code>&lt;&lt;&lt;image_N&gt;&gt;&gt;</code>.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={copy}
          disabled={!translatedPrompt}
        >
          {copied ? (
            <>
              <Check className="mr-1 size-3.5" /> Copié
            </>
          ) : (
            <>
              <Copy className="mr-1 size-3.5" /> Copier
            </>
          )}
        </Button>
      </CardHeader>

      <CardContent className="space-y-3">
        <pre
          className={cn(
            'whitespace-pre-wrap break-words rounded-md border bg-muted/30 px-3 py-3 font-mono text-[11px] leading-relaxed',
            !translatedPrompt && 'text-muted-foreground',
          )}
        >
          {translatedPrompt ||
            (result.prompt
              ? isTranslating
                ? 'Traduction en cours…'
                : 'En attente de la traduction…'
              : 'Ajoute du texte dans Action ou Dialogue pour générer le prompt.')}
        </pre>

        {result.warnings.length > 0 && (
          <div className="space-y-1">
            {result.warnings.map((w, i) => (
              <p
                key={`warn-${i}`}
                className="flex items-start gap-1.5 rounded border border-yellow-500/30 bg-yellow-500/5 px-2 py-1.5 text-[11px] text-yellow-700 dark:text-yellow-400"
              >
                <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                <span>{w}</span>
              </p>
            ))}
          </div>
        )}

        {result.slots.length > 0 && (
          <div>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Slots alloués
            </p>
            <ul className="space-y-1">
              {result.slots.map((s) => (
                <li
                  key={`${s.kind}-${s.index}`}
                  className="flex items-center gap-2 rounded border bg-background/50 px-2 py-1 text-[11px]"
                >
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10px]">
                    {s.tag}
                  </code>
                  <span className="truncate">{s.label}</span>
                  <span className="ml-auto text-[9px] uppercase text-muted-foreground">
                    {s.kind}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
