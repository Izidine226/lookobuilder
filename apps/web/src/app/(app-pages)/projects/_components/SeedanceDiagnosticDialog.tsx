'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { testAssetForSeedanceAction } from '@/data/user/asset-safety';
import type {
  SceneEditViewCharacter,
  SceneEditViewLocation,
} from '@/data/user/scenes';
import { cn } from '@/lib/utils';
import {
  AlertTriangle,
  Check,
  PlayCircle,
  Shield,
  ShieldQuestion,
  X,
} from 'lucide-react';
import Image from 'next/image';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

type AssetRow = {
  id: string;
  name: string;
  kind: 'character' | 'location';
  imageUrl: string;
};

type Status = 'idle' | 'testing' | 'pass' | 'blocked' | 'inconclusive';

interface SeedanceDiagnosticDialogProps {
  characters: SceneEditViewCharacter[];
  locations: SceneEditViewLocation[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * One-stop diagnostic for the catalog against Seedance moderation.
 *
 * Why a modal :
 *   - Each test costs ~$0.01, so we keep it explicit (no surprise bill).
 *   - Results are most useful when you can see the whole catalog at a
 *     glance — modal gives the surface area to do that without crowding
 *     the editor.
 *   - Decoupled from the LibraryPanel UI so a future "diagnostic for
 *     other providers" can plug into the same modal shell.
 *
 * Behavior :
 *   - Each row : thumbnail, name, status pill, "Tester" button.
 *   - Header : "Tout tester" (parallel batch, with a soft cap of 3 in
 *     flight to be polite to the API).
 *   - Status persists only for the modal's lifetime — closing forgets.
 *
 * SOLID:
 *   - SRP : it ONLY runs / displays Seedance pre-flight. Persistence
 *     and styling live elsewhere.
 *   - DIP : the action `testAssetForSeedanceAction` is the abstraction —
 *     this UI doesn't know about ARK keys / endpoints.
 */
export function SeedanceDiagnosticDialog({
  characters,
  locations,
  open,
  onOpenChange,
}: SeedanceDiagnosticDialogProps) {
  const rows = useMemo<AssetRow[]>(() => {
    const cs: AssetRow[] = characters
      .filter((c) => c.imageUrl)
      .map((c) => ({
        id: c.id,
        name: c.name,
        kind: 'character',
        imageUrl: c.imageUrl as string,
      }));
    const ls: AssetRow[] = locations
      .filter((l) => l.imageUrl)
      .map((l) => ({
        id: l.id,
        name: l.name,
        kind: 'location',
        imageUrl: l.imageUrl as string,
      }));
    return [...cs, ...ls];
  }, [characters, locations]);

  const [status, setStatus] = useState<Record<string, Status>>({});
  const [details, setDetails] = useState<Record<string, string>>({});
  const [batchRunning, setBatchRunning] = useState(false);

  const keyOf = (r: AssetRow) => `${r.kind}-${r.id}`;

  const runOne = async (row: AssetRow) => {
    const k = keyOf(row);
    setStatus((s) => ({ ...s, [k]: 'testing' }));
    try {
      const res = await testAssetForSeedanceAction({
        assetUrl: row.imageUrl,
        label: row.name,
      });
      if (res?.serverError) {
        setStatus((s) => ({ ...s, [k]: 'inconclusive' }));
        setDetails((d) => ({ ...d, [k]: res.serverError ?? '' }));
        return;
      }
      const out = res?.data;
      if (!out) {
        setStatus((s) => ({ ...s, [k]: 'inconclusive' }));
        return;
      }
      if (out.ok) {
        setStatus((s) => ({ ...s, [k]: 'pass' }));
        setDetails((d) => ({ ...d, [k]: `OK (job ${out.jobId.slice(0, 12)}…)` }));
      } else if (out.reason === 'real-person-detected') {
        setStatus((s) => ({ ...s, [k]: 'blocked' }));
        setDetails((d) => ({ ...d, [k]: out.detail }));
      } else {
        setStatus((s) => ({ ...s, [k]: 'inconclusive' }));
        setDetails((d) => ({ ...d, [k]: out.detail }));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Échec';
      setStatus((s) => ({ ...s, [k]: 'inconclusive' }));
      setDetails((d) => ({ ...d, [k]: msg }));
    }
  };

  /** Batch runner with a 3-in-flight cap — polite to ARK quotas, fast
   *  enough on a typical catalog (4-8 assets). */
  const runAll = async () => {
    if (batchRunning) return;
    setBatchRunning(true);
    try {
      const queue = [...rows];
      const inflight = new Set<Promise<void>>();
      while (queue.length > 0 || inflight.size > 0) {
        while (inflight.size < 3 && queue.length > 0) {
          const row = queue.shift() as AssetRow;
          const p = runOne(row).finally(() => inflight.delete(p));
          inflight.add(p);
        }
        if (inflight.size > 0) {
          await Promise.race(inflight);
        }
      }
      toast.success('Diagnostic terminé');
    } finally {
      setBatchRunning(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="px-6 pt-6">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Shield className="size-4 text-primary" />
            Diagnostic Seedance
          </DialogTitle>
          <DialogDescription>
            Seedance 2.0 (BytePlus) bloque les images contenant un{' '}
            <strong>visage humain réel</strong> (politique anti-deepfake) — y
            compris les portraits photoréalistes générés par IA. Ce
            diagnostic teste chaque asset du catalogue pour te dire lesquels
            sont utilisables. Coût : ~$0.01 par test.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-2 border-b bg-muted/20 px-6 py-2">
          <p className="text-[11px] text-muted-foreground">
            {rows.length} asset{rows.length > 1 ? 's' : ''} avec photo
          </p>
          <Button
            type="button"
            size="sm"
            onClick={runAll}
            disabled={batchRunning || rows.length === 0}
          >
            {batchRunning ? (
              <Spinner className="mr-1 size-3.5" />
            ) : (
              <PlayCircle className="mr-1 size-3.5" />
            )}
            Tout tester
          </Button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto px-6 py-3">
          {rows.length === 0 ? (
            <p className="rounded-md border border-dashed bg-muted/10 px-3 py-6 text-center text-xs text-muted-foreground">
              Aucun asset avec photo dans le catalogue. Ajoute des
              personnages / lieux avec une photo de référence d'abord.
            </p>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const k = keyOf(r);
                const st = status[k] ?? 'idle';
                const d = details[k] ?? '';
                return (
                  <li
                    key={k}
                    className={cn(
                      'flex items-center gap-3 rounded-md border bg-background p-2 transition',
                      st === 'pass' && 'border-emerald-500/40 bg-emerald-500/5',
                      st === 'blocked' && 'border-red-500/40 bg-red-500/5',
                      st === 'inconclusive' && 'border-amber-500/40 bg-amber-500/5',
                    )}
                  >
                    <div className="relative size-12 shrink-0 overflow-hidden rounded border bg-muted">
                      <Image
                        src={r.imageUrl}
                        alt={r.name}
                        fill
                        sizes="48px"
                        className="object-cover"
                        unoptimized
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        @{r.name}
                        <span className="ml-2 rounded bg-muted px-1 py-0.5 text-[9px] uppercase tracking-wide text-muted-foreground">
                          {r.kind === 'character' ? 'Perso' : 'Lieu'}
                        </span>
                      </p>
                      <StatusLine status={st} detail={d} />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => runOne(r)}
                      disabled={st === 'testing' || batchRunning}
                      className="h-8 px-2 text-[11px]"
                    >
                      {st === 'testing' ? (
                        <Spinner className="mr-1 size-3" />
                      ) : (
                        <Shield className="mr-1 size-3" />
                      )}
                      {st === 'idle' ? 'Tester' : 'Re-tester'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <DialogFooter className="border-t bg-muted/20 px-6 py-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Fermer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * One-line status display under the asset name. Compact — the verbose
 * detail string sits on hover via the row's title attribute (browser
 * tooltip) since our Tooltip primitive isn't imported here.
 */
function StatusLine({ status, detail }: { status: Status; detail: string }) {
  switch (status) {
    case 'pass':
      return (
        <p
          className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-600"
          title={detail}
        >
          <Check className="size-3" />
          Accepté par Seedance
        </p>
      );
    case 'blocked':
      return (
        <p
          className="mt-0.5 flex items-center gap-1 text-[11px] text-red-600"
          title={detail}
        >
          <X className="size-3" />
          Bloqué — visage réel détecté. Stylise l'image, ou utilise Kling /
          Grok pour cette scène.
        </p>
      );
    case 'inconclusive':
      return (
        <p
          className="mt-0.5 flex items-center gap-1 text-[11px] text-amber-600"
          title={detail}
        >
          <AlertTriangle className="size-3" />
          Inconclusif — {detail.slice(0, 60)}
          {detail.length > 60 ? '…' : ''}
        </p>
      );
    case 'testing':
      return (
        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-amber-600">
          <Spinner className="size-3" />
          Test en cours…
        </p>
      );
    case 'idle':
    default:
      return (
        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
          <ShieldQuestion className="size-3" />
          Pas encore testé
        </p>
      );
  }
}
