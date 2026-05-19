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
import JSZip from 'jszip';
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
import { Archive, Copy, Download, ExternalLink, Share2 } from 'lucide-react';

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
  /** Pre-known URLs so the modal can preview the selected frames before
   *  the user clicks 'Générer le pack' (no DB round-trip needed). */
  startImageUrl?: string | null;
  endImageUrl?: string | null;
}

export function ExportSceneAnimateDialog({
  sceneId,
  durationSeconds,
  aspectRatio,
  resolution,
  providerHint,
  startImageUrl,
  endImageUrl,
}: ExportSceneAnimateDialogProps) {
  const [open, setOpen] = useState(false);
  const [platforms, setPlatforms] = useState<Platform[] | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState<string | null>(null);
  const [pack, setPack] = useState<ExportPack | null>(null);
  const [loading, setLoading] = useState(false);
  const [zipping, setZipping] = useState(false);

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

  async function copyImage(url: string, label: string, filename: string) {
    if (!('ClipboardItem' in window) || !navigator.clipboard?.write) {
      toast.error('Presse-papier image non supporté par ce navigateur — utilise « Télécharger »');
      return;
    }
    try {
      // The Clipboard API only accepts image/png across browsers. Most
      // of our frames are JPEG → we re-encode to PNG via canvas. This
      // also requires the source to be CORS-loadable (Supabase storage
      // exposes the right headers).
      const pngBlob = await fetchAsPng(url);
      // biome-ignore lint/suspicious/noExplicitAny: ClipboardItem typing varies
      const item = new (window as any).ClipboardItem({ 'image/png': pngBlob });
      // biome-ignore lint/suspicious/noExplicitAny: write payload typing
      await (navigator.clipboard as any).write([item]);
      toast.success(`${label} copiée (presse-papier)`);
    } catch (e) {
      // Most failures here are non-recoverable in-browser (tainted
      // canvas, permission denied, focus issue). Fall back to a
      // download so the user keeps moving.
      console.warn('[export] copy image failed, falling back to download', e);
      toast.error(
        `${label} : copie impossible — fichier téléchargé à la place.`,
      );
      downloadImage(url, filename);
    }
  }

  async function downloadZip() {
    if (!pack) return;
    setZipping(true);
    try {
      const blob = await buildPackZip(pack);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slugifyPlatform(pack.platformLabel)}_pack.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      // Revoke after a tick so Safari has time to start the download.
      setTimeout(() => URL.revokeObjectURL(url), 1_000);
      // Pousse aussi le plan dans le presse-papier : un seul click =
      // ZIP téléchargé + plan prêt à coller dans une note / un chat.
      // Tolère l'échec (Safari peut bloquer si le contexte n'est pas
      // user-gesture) — le bouton "Copier le plan" reste dispo.
      try {
        await navigator.clipboard.writeText(formatActionPlan(pack));
        toast.success(
          'ZIP téléchargé + plan copié — drag & drop dans Kling',
        );
      } catch {
        toast.success('ZIP téléchargé — drag & drop dans Kling');
      }
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : 'ZIP : échec de la génération',
      );
    } finally {
      setZipping(false);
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

        {/* Preview instant des frames sélectionnées — confirme à l'utilisateur
            que les bonnes images vont être exportées avant même de générer
            le pack complet. */}
        {(startImageUrl || endImageUrl) && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <FramePreview url={startImageUrl} label="Image de départ" />
            <FramePreview url={endImageUrl} label="Image de fin" />
          </div>
        )}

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
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="default"
                  onClick={downloadZip}
                  disabled={zipping}
                  title="Télécharge un ZIP avec tous les fichiers numérotés + prompts/params — drag & drop l'ensemble dans Kling."
                >
                  {zipping ? (
                    <Spinner />
                  ) : (
                    <Archive className="h-4 w-4 mr-1" />
                  )}
                  Télécharger tout (ZIP)
                </Button>
                <Button asChild size="sm" variant="outline">
                  <a href={pack.platformUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-4 w-4 mr-1" /> Ouvrir la plateforme
                  </a>
                </Button>
              </div>
            </div>

            <section>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-medium">Plan d'action</h3>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    copyText(formatActionPlan(pack), "Plan d'action")
                  }
                >
                  <Copy className="h-4 w-4 mr-1" /> Copier le plan
                </Button>
              </div>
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
  onCopyImage: (url: string, label: string, filename: string) => void;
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
    return <ImageField field={field} onCopyImage={onCopyImage} onDownload={onDownload} />;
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

function FramePreview({ url, label }: { url?: string | null; label: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="border rounded p-2 flex flex-col items-center gap-1 bg-muted/20">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      {url ? (
        broken ? (
          <div className="h-32 w-full rounded border bg-destructive/10 text-destructive flex items-center justify-center text-[10px] text-center px-1">
            image inaccessible
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url}
            alt={label}
            className="h-32 w-full object-contain rounded bg-black/30"
            onError={() => setBroken(true)}
          />
        )
      ) : (
        <div className="h-32 w-full rounded border border-dashed flex items-center justify-center text-[10px] text-muted-foreground">
          non définie
        </div>
      )}
    </div>
  );
}

function ImageField({
  field,
  onCopyImage,
  onDownload,
}: {
  field: Extract<ExportField, { kind: 'image' }>;
  onCopyImage: (url: string, label: string, filename: string) => void;
  onDownload: (url: string, filename: string) => void;
}) {
  const [broken, setBroken] = useState(false);
  const hint = field.targetUI ? (
    <div className="text-[11px] text-muted-foreground">→ {field.targetUI}</div>
  ) : null;
  return (
    <div className="border rounded p-3 flex items-start gap-3">
      {broken || !field.url ? (
        <div className="h-24 w-24 rounded border bg-destructive/10 text-destructive flex items-center justify-center text-[10px] text-center px-1 shrink-0">
          image inaccessible
        </div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={field.url}
          alt={field.label}
          className="h-24 w-24 object-cover rounded border bg-muted shrink-0"
          onError={() => setBroken(true)}
        />
      )}
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium">{field.label}</div>
        {hint}
        <div className="text-[11px] text-muted-foreground truncate">{field.filename}</div>
        {(broken || !field.url) && (
          <div className="mt-1 text-[10px] text-muted-foreground break-all">
            URL : <a className="underline" href={field.url} target="_blank" rel="noopener noreferrer">{field.url || '(vide)'}</a>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-1 shrink-0">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onDownload(field.url, field.filename)}
          disabled={!field.url}
        >
          <Download className="h-4 w-4 mr-1" /> Télécharger
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onCopyImage(field.url, field.label, field.filename)}
          disabled={!field.url}
        >
          <Copy className="h-4 w-4 mr-1" /> Copier l'image
        </Button>
      </div>
    </div>
  );
}

/** Fetch any image URL and re-encode it to PNG so the Clipboard API
 *  accepts it. JPEG / WebP are silently rejected by Chrome and Safari
 *  on `clipboard.write`.
 *
 *  Strategy: `fetch()` the bytes, wrap them in an object URL, then
 *  decode into an Image element. Object URLs are same-origin from the
 *  browser's CORS perspective so the canvas never gets tainted — even
 *  if the source CDN didn't send `Access-Control-Allow-Origin`. */
async function fetchAsPng(url: string): Promise<Blob> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Fetch image HTTP ${resp.status}`);
  const srcBlob = await resp.blob();
  // Short-circuit if the source is already PNG.
  if (srcBlob.type === 'image/png') return srcBlob;
  const objectUrl = URL.createObjectURL(srcBlob);
  try {
    const img = await loadImage(objectUrl);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas non disponible.');
    ctx.drawImage(img, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Encodage PNG échoué.'))),
        'image/png',
      );
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error('Décodage image impossible.'));
    img.src = src;
  });
}

/** Build an ordered ZIP containing every field of the pack so the user
 *  can drag-drop the whole bundle into the target platform without
 *  thinking about which file goes where:
 *   - Images are prefixed `01_`, `02_`, … in the exact order their
 *     fields appear in the pack (= slot order in the platform UI).
 *   - Text fields are concatenated into one `prompts.txt` per id, plus
 *     a single `README.txt` with the steps so the user has the
 *     paste-and-click instructions inside the bundle too.
 *   - Numeric / select fields land in `params.txt` as `key: value` lines.
 *  Image fetches run in parallel; we tolerate per-image failures (the
 *  ZIP still ships, the missing file is logged in the README). */
async function buildPackZip(pack: ExportPack): Promise<Blob> {
  const zip = new JSZip();
  const folderName = slugifyPlatform(pack.platformLabel) + '_pack';
  const root = zip.folder(folderName) ?? zip;

  // Walk fields in declared order. Numbered prefix is shared across
  // images so multi-select drag preserves order on Kling.
  const imageFields = pack.fields.filter(
    (f): f is Extract<ExportField, { kind: 'image' }> => f.kind === 'image',
  );
  const padWidth = String(imageFields.length).length;

  const missingImages: string[] = [];
  await Promise.all(
    imageFields.map(async (f, i) => {
      const prefix = String(i + 1).padStart(padWidth, '0');
      // `f.filename` is server-built and already includes the ref name
      // (e.g. `ep1_a1b2_ref1_Alice.jpg`) — we strip the scene label
      // since the user doesn't need it in this context and prefix with
      // a stable slot number instead.
      const cleanName = stripSceneLabel(f.filename);
      try {
        const resp = await fetch(f.url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const blob = await resp.blob();
        root.file(`${prefix}_${cleanName}`, blob);
      } catch (e) {
        console.warn('[zip] image fetch failed', f.url, e);
        missingImages.push(`${prefix}_${cleanName} (${f.url})`);
      }
    }),
  );

  // Text fields → one .txt each, named after the field id so they sit
  // alphabetically near the right block (prompt.txt, prompt_fr.txt,
  // omni_*.txt, dialogue_*.txt, cast.txt).
  for (const f of pack.fields) {
    if (f.kind !== 'text') continue;
    root.file(`${f.id}.txt`, `${f.label}\n\n${f.value}\n`);
  }

  // Numbers + selects → single params.txt for quick scan.
  const paramLines = pack.fields
    .filter((f) => f.kind === 'number' || f.kind === 'select')
    .map((f) => {
      const v = String((f as { value: string | number }).value);
      const unit = f.kind === 'number' && f.unit ? ` ${f.unit}` : '';
      const hint = f.targetUI ? `  → ${f.targetUI}` : '';
      return `${f.label}: ${v}${unit}${hint}`;
    });
  if (paramLines.length > 0) {
    root.file('params.txt', paramLines.join('\n') + '\n');
  }

  // README: the steps + a manifest of every file so the user can audit
  // what landed in the ZIP. Markdown-ish but readable as plain text.
  const readme: string[] = [
    `# ${pack.platformLabel}`,
    pack.platformUrl,
    '',
    '## Étapes',
    ...pack.steps.map((s, i) => `${i + 1}. ${stripInlineMd(s)}`),
    '',
    '## Contenu du ZIP',
    ...imageFields.map((f, i) => {
      const prefix = String(i + 1).padStart(padWidth, '0');
      const cleanName = stripSceneLabel(f.filename);
      const target = f.targetUI ? `  → ${f.targetUI}` : '';
      return `- ${prefix}_${cleanName} — ${f.label}${target}`;
    }),
  ];
  if (missingImages.length > 0) {
    readme.push(
      '',
      '## ⚠️ Images non récupérées',
      'Ces fichiers n’ont pas pu être téléchargés (URL expirée ou bloquée).',
      'Récupère-les manuellement depuis la modale LOOKO :',
      ...missingImages.map((m) => `- ${m}`),
    );
  }
  root.file('README.txt', readme.join('\n') + '\n');

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

/** Texte plat du plan d'action — destiné au presse-papier (pas au DOM).
 *  Reprend les `steps` du pack, ajoute en tête l'URL plateforme et en
 *  pied un récap rapide des paramètres + le prompt principal, pour
 *  qu'un seul collage dans une note suffise à retrouver toute la
 *  recette. Les `**bold**` / `[label](url)` markdown des steps sont
 *  aplatis (le presse-papier reste du texte brut). */
function formatActionPlan(pack: ExportPack): string {
  const lines: string[] = [];
  lines.push(`# ${pack.platformLabel}`);
  lines.push(pack.platformUrl);
  lines.push('');
  lines.push('## Étapes');
  pack.steps.forEach((s, i) => {
    lines.push(`${i + 1}. ${stripInlineMd(s)}`);
  });

  // Récap params + prompt — sans re-dumper toutes les variantes
  // intermédiaires (ça noierait le presse-papier).
  const params = pack.fields.filter(
    (f) => f.kind === 'number' || f.kind === 'select',
  );
  if (params.length > 0) {
    lines.push('', '## Paramètres');
    for (const f of params) {
      const v = String((f as { value: string | number }).value);
      const unit = f.kind === 'number' && f.unit ? ` ${f.unit}` : '';
      lines.push(`- ${f.label}: ${v}${unit}`);
    }
  }

  const prompt = pack.fields.find(
    (f): f is Extract<ExportField, { kind: 'text' }> =>
      f.kind === 'text' && f.id === 'prompt',
  );
  if (prompt) {
    lines.push('', '## Prompt (EN)', prompt.value);
  }

  return lines.join('\n') + '\n';
}

function slugifyPlatform(label: string): string {
  return label
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

/** The server-built filename embeds the scene label as a prefix
 *  (`ep1_a1b2_ref1_Alice.jpg`). Inside the ZIP we already have the
 *  scene folder name, so the prefix is noise — strip it. */
function stripSceneLabel(filename: string): string {
  // Match `<anything>_(start|end|ref<N>_<name>).<ext>`
  const m = filename.match(/_(start|end|ref\d+_.+?)(\.[a-z0-9]+)$/i);
  return m ? `${m[1]}${m[2]}` : filename;
}

function stripInlineMd(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)');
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
