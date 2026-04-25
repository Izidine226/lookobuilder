'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { AlertTriangle, Check, Copy, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { OmniCompileResult } from '../_domain/omni-compiler';

/**
 * Live preview of the scene compiled into a Kling Omni-grammar prompt.
 * The compiler runs upstream (in SimpleSceneEditor via useMemo) — this
 * component only renders the result and offers a copy-to-clipboard action.
 */
export function OmniPromptPanel({
  result,
}: {
  result: OmniCompileResult;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!result.prompt) return;
    try {
      await navigator.clipboard.writeText(result.prompt);
      setCopied(true);
      toast.success('Prompt Omni copié');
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
          </CardTitle>
          <p className="text-[11px] text-muted-foreground">
            Compilé en direct : personnages → <code>&lt;&lt;&lt;element_N&gt;&gt;&gt;</code>,
            photos → <code>&lt;&lt;&lt;image_N&gt;&gt;&gt;</code>, plans expansés.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={copy}
          disabled={!result.prompt}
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
            !result.prompt && 'text-muted-foreground',
          )}
        >
          {result.prompt ||
            'Ajoute du texte dans Action ou Dialogue pour générer le prompt Omni.'}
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
