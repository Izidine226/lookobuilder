'use client';

import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { ExportResult } from '../_domain/exporter';

interface PromptPreviewPanelProps {
  result: ExportResult;
  exporterLabel: string;
}

/**
 * Live rendering of the exporter output: the prompt string, the allocated
 * slots, and a copy button. Future exporters plug in by swapping the result.
 */
export function PromptPreviewPanel({
  result,
  exporterLabel,
}: PromptPreviewPanelProps) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result.prompt);
      setCopied(true);
      toast.success('Prompt copié');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Impossible de copier');
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center justify-between border-b px-4 py-2.5">
        <div>
          <h2 className="text-sm font-semibold">Aperçu du prompt</h2>
          <p className="text-[11px] text-muted-foreground">
            Cible : {exporterLabel}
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
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* Prompt block */}
        <section>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Prompt final
          </p>
          <pre
            className={cn(
              'whitespace-pre-wrap break-words rounded-md border bg-muted/30 px-3 py-3 text-xs leading-relaxed',
              !result.prompt && 'text-muted-foreground',
            )}
          >
            {result.prompt || 'Composez la scène pour voir le prompt ici.'}
          </pre>
        </section>

        <Separator />

        {/* Slot map */}
        <section>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Mapping des références
          </p>
          {result.slots.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Aucun tag alloué — ajoutez des personnages ou des images.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {result.slots.map((s) => (
                <li
                  key={`${s.kind}-${s.index}-${s.refId}`}
                  className="flex items-center gap-2 rounded border bg-muted/20 px-2 py-1.5 text-xs"
                >
                  <code className="rounded bg-background px-1.5 py-0.5 font-mono text-[11px]">
                    {s.tag}
                  </code>
                  <span className="truncate">{s.label}</span>
                  <span className="ml-auto text-[10px] uppercase text-muted-foreground">
                    {s.kind}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* JSON payload (debug / API export) */}
        {result.payload && (
          <>
            <Separator />
            <section>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Payload structuré
              </p>
              <pre className="whitespace-pre-wrap break-all rounded border bg-muted/20 px-2 py-2 text-[11px] leading-relaxed text-muted-foreground">
                {JSON.stringify(result.payload, null, 2)}
              </pre>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
