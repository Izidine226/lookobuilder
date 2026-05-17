'use client';

/**
 * "Export this scene animation" dialog.
 *
 * Lets the user pick a target platform (Kling.ai today, others later),
 * fetches the export pack from the server, and renders every field
 * with a Copy / Download button so the user can recreate the same
 * generation on the platform's web UI without paying for the API.
 */

import { useState } from 'react';
import { toast } from 'sonner';
import {
  exportSceneAnimateAction,
  listSceneAnimatePlatformsAction,
} from '@/data/user/export-scene';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Copy, Download, ExternalLink, Share2 } from 'lucide-react';

type Platform = { id: string; label: string; url: string };
// Re-declared locally to avoid pulling server-only types client-side.
type ExportField =
  | { id: string; label: string; kind: 'text'; value: string; targetUI?: string }
  | { id: string; label: string; kind: 'image'; url: string; filename: string; targetUI?: string }
  | { id: string; label: string; kind: 'number'; value: number; unit?: string; targetUI?: string }
  | { id: string; label: string; kind: 'select'; value: string; options?: string[]; targetUI?: string };
type ExportPack = {
  platformLabel: string;
  platformUrl: string;
  steps: string[];
  fields: ExportField[];
};

interface ExportSceneAnimateDialogProps {
  sceneId: string;
  durationSeconds: number;
  aspectRatio?: '9:16' | '16:9' | '1:1' | '4:3' | '3:4' | '3:2' | '2:3';
  resolution?: '480p' | '720p' | '1080p';
  providerHint?: string;
}

export function ExportSceneAnimateDialog({
  sceneId,
  durationSeconds,
  aspectRatio,
  resolution,
  providerHint,
}: ExportSceneAnimateDialogProps) {
  const [open, setOpen] = useState(false);
  const [platforms, setPlatforms] = useState<Platform[] | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState<string | null>(null);
  const [pack, setPack] = useState<ExportPack | null>(null);
  const [loading, setLoading] = useState(false);

  // Lazy-load platforms when the dialog opens.
  async function loadPlatforms() {
    if (platforms !== null) return;
    try {
      const res = await listSceneAnimatePlatformsAction({});
      const list = (res?.data ?? []) as Platform[];
      setPlatforms(list);
      if (list.length === 1) setSelectedPlatform(list[0].id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Plateformes indisponibles');
    }
  }

  async function generatePack() {
    if (!selectedPlatform) return;
    setLoading(true);
    setPack(null);
    try {
      const res = await exportSceneAnimateAction({
        sceneId,
        // biome-ignore lint/suspicious/noExplicitAny: enum narrowing
        platformId: selectedPlatform as any,
        durationSeconds,
        aspectRatio,
        resolution,
        // biome-ignore lint/suspicious/noExplicitAny: enum narrowing
        providerHint: providerHint as any,
      });
      if (res?.serverError) throw new Error(res.serverError);
      const data = res?.data as ExportPack | undefined;
      if (!data) throw new Error('Pack vide.');
      setPack(data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Échec de la génération');
    } finally {
      setLoading(false);
    }
  }

  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copié`);
    } catch {
      toast.error('Copie impossible (navigateur)');
    }
  }

  async function copyImage(url: string, label: string) {
    try {
      const resp = await fetch(url);
      const blob = await resp.blob();
      if (!('ClipboardItem' in window)) {
        throw new Error('ClipboardItem non supporté');
      }
      // biome-ignore lint/suspicious/noExplicitAny: ClipboardItem typing varies
      const item = new (window as any).ClipboardItem({ [blob.type]: blob });
      // biome-ignore lint/suspicious/noExplicitAny: writeImage path
      await (navigator.clipboard as any).write([item]);
      toast.success(`${label} copiée (presse-papier)`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Copie image impossible');
    }
  }

  function downloadImage(url: string, filename: string) {
    // Force download via a temporary anchor — works cross-origin only
    // if the server sends Content-Disposition. As a fallback, opens the
    // URL in a new tab so the user can save it manually.
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) loadPlatforms(); }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <Share2 className="h-4 w-4" /> Exporter pour rejouer ailleurs
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Rejouer cette animation sur une plateforme tierce</DialogTitle>
          <DialogDescription>
            Choisis la plateforme cible : l'app prépare tous les éléments (prompt,
            images, paramètres) pour que tu reproduises exactement la même génération
            via leur interface web, sans passer par l'API.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-end gap-3 mt-3">
          <div className="flex-1">
            <label className="text-xs text-muted-foreground mb-1 block">Plateforme</label>
            <Select
              value={selectedPlatform ?? ''}
              onValueChange={(v) => { setSelectedPlatform(v); setPack(null); }}
            >
              <SelectTrigger>
                <SelectValue placeholder={platforms === null ? 'Chargement…' : 'Sélectionne une plateforme'} />
              </SelectTrigger>
              <SelectContent>
                {(platforms ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={generatePack} disabled={!selectedPlatform || loading}>
            {loading ? <Spinner /> : 'Générer le pack'}
          </Button>
        </div>

        {pack && (
          <div className="mt-5 space-y-4">
            <div className="flex items-center justify-between bg-muted/40 rounded p-3">
              <div className="text-sm">
                <div className="font-medium">{pack.platformLabel}</div>
                <a
                  href={pack.platformUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-muted-foreground inline-flex items-center gap-1 hover:underline"
                >
                  {pack.platformUrl} <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <Button asChild size="sm" variant="outline">
                <a href={pack.platformUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4 mr-1" /> Ouvrir la plateforme
                </a>
              </Button>
            </div>

            <section>
              <h3 className="text-sm font-medium mb-2">Étapes</h3>
              <ol className="list-decimal pl-5 space-y-1 text-sm">
                {pack.steps.map((s) => (
                  <li key={s} dangerouslySetInnerHTML={{ __html: renderInlineMd(s) }} />
                ))}
              </ol>
            </section>

            <section className="space-y-3">
              <h3 className="text-sm font-medium">Inputs (à copier / uploader)</h3>
              {pack.fields.map((f) => (
                <FieldBlock
                  key={f.id}
                  field={f}
                  onCopyText={copyText}
                  onCopyImage={copyImage}
                  onDownload={downloadImage}
                />
              ))}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FieldBlock({
  field,
  onCopyText,
  onCopyImage,
  onDownload,
}: {
  field: ExportField;
  onCopyText: (v: string, label: string) => void;
  onCopyImage: (url: string, label: string) => void;
  onDownload: (url: string, filename: string) => void;
}) {
  const hint = field.targetUI ? (
    <div className="text-[11px] text-muted-foreground">→ {field.targetUI}</div>
  ) : null;

  if (field.kind === 'text') {
    return (
      <div className="border rounded p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-medium">{field.label}</div>
            {hint}
          </div>
          <Button size="sm" variant="ghost" onClick={() => onCopyText(field.value, field.label)}>
            <Copy className="h-4 w-4 mr-1" /> Copier
          </Button>
        </div>
        <pre className="text-xs whitespace-pre-wrap bg-muted/30 rounded p-2 max-h-48 overflow-auto">
          {field.value}
        </pre>
      </div>
    );
  }

  if (field.kind === 'image') {
    return (
      <div className="border rounded p-3 flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={field.url}
          alt={field.label}
          className="h-24 w-24 object-cover rounded border bg-muted"
        />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium truncate">{field.label}</div>
          {hint}
          <div className="text-[11px] text-muted-foreground truncate">{field.filename}</div>
        </div>
        <div className="flex flex-col gap-1 shrink-0">
          <Button size="sm" variant="ghost" onClick={() => onDownload(field.url, field.filename)}>
            <Download className="h-4 w-4 mr-1" /> Télécharger
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onCopyImage(field.url, field.label)}>
            <Copy className="h-4 w-4 mr-1" /> Copier l'image
          </Button>
        </div>
      </div>
    );
  }

  // number | select
  const value = String((field as { value: string | number }).value);
  return (
    <div className="border rounded p-3 flex items-center justify-between gap-2">
      <div>
        <div className="text-sm font-medium">{field.label}</div>
        {hint}
        <div className="text-sm font-mono mt-1">
          {value}
          {field.kind === 'number' && field.unit ? ` ${field.unit}` : null}
        </div>
      </div>
      <Button size="sm" variant="ghost" onClick={() => onCopyText(value, field.label)}>
        <Copy className="h-4 w-4 mr-1" /> Copier
      </Button>
    </div>
  );
}

/** Minimal inline-markdown renderer for the steps: `**bold**`, `[label](url)`. */
function renderInlineMd(text: string): string {
  const esc = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return esc
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(
      /\[([^\]]+)\]\(([^)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer" class="underline">$1</a>',
    );
}
