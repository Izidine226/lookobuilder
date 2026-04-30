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
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { MentionTextarea } from './MentionTextarea';
import {
  editSceneImageAction,
  listImageEditorsAction,
} from '@/data/user/scenes';
import { cn } from '@/lib/utils';
import {
  Camera,
  Check,
  Images,
  Sparkles,
  UserPlus,
  Wand2,
  X,
} from 'lucide-react';
import { EpisodeImageGalleryDialog } from './EpisodeImageGalleryDialog';
import Image from 'next/image';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  ANGLE_LABELS,
  type CameraAngle,
  type CameraDistance,
  type CameraHeight,
  DISTANCE_LABELS,
  HEIGHT_LABELS,
  compileFreeEditInstruction,
  compileRepositionInstruction,
} from '../_domain/reposition-compiler';
import type { MentionOption } from './MentionTextarea';

interface SceneImageEditDialogProps {
  sceneId: string;
  projectId: string;
  frame: 'start' | 'end';
  /** Source URL — shown as a thumbnail so the user knows what they're editing. */
  sourceUrl: string;
  /** Catalog (characters + locations) — fed into the "Add element" picker. */
  mentionOptions: MentionOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called once a new variant is persisted. The parent uses this to refresh
   *  its local state without a page reload. */
  onApplied: (newUrl: string) => void;
}

type Mode = 'reposition' | 'free';

/**
 * Modal that lets the user re-render or augment a scene's keyframe via the
 * AI editor (Nano Banana Pro).
 *
 * Two modes :
 *   - **Repositionner** : structured camera form → compiled to a precise
 *     English instruction. The instruction preview is visible so the user
 *     sees exactly what the model will receive.
 *   - **Édition libre**  : free-text prompt + reference picker (catalog
 *     characters / locations). Useful for "add @Marie", "lumière dorée",
 *     "remplace le décor par un café".
 *
 * Persistence is delegated to editSceneImageAction — this component only
 * builds the instruction + references payload.
 */
export function SceneImageEditDialog({
  sceneId,
  projectId,
  frame,
  sourceUrl,
  mentionOptions,
  open,
  onOpenChange,
  onApplied,
}: SceneImageEditDialogProps) {
  const [mode, setMode] = useState<Mode>('reposition');
  const [submitting, setSubmitting] = useState(false);
  // Editor picker — populated from the server (only configured ones).
  const [editors, setEditors] = useState<{ id: string; label: string }[]>([]);
  const [editorId, setEditorId] = useState<string | undefined>();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await listImageEditorsAction({});
        if (cancelled) return;
        const list = res?.data ?? [];
        setEditors(list);
        if (!editorId && list[0]) setEditorId(list[0].id);
      } catch {
        // best-effort
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Reset transient state every time the dialog opens. The component stays
  // mounted across opens (cf. parent), so without this the gallery refs +
  // free prompt would carry between two unrelated edits.
  useEffect(() => {
    if (!open) return;
    setGalleryRefs([]);
    setPickedRefIds([]);
    setFreePrompt('');
    setRepoExtra('');
    setMode('reposition');
  }, [open, sourceUrl]);

  // -- Reposition state ----------------------------------------------------
  const [angle, setAngle] = useState<CameraAngle>('three_quarter_left');
  const [distance, setDistance] = useState<CameraDistance>('medium');
  const [height, setHeight] = useState<CameraHeight>('eye_level');
  const [preserveSubjects, setPreserveSubjects] = useState(true);
  const [preserveSetting, setPreserveSetting] = useState(true);
  const [preserveLighting, setPreserveLighting] = useState(true);
  const [repoExtra, setRepoExtra] = useState('');

  // -- Free edit state -----------------------------------------------------
  const [freePrompt, setFreePrompt] = useState('');
  const [pickedRefIds, setPickedRefIds] = useState<string[]>([]);
  const togglePickRef = (id: string) => {
    setPickedRefIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };
  const pickedRefs = useMemo(
    () => mentionOptions.filter((m) => pickedRefIds.includes(m.id) && m.imageUrl),
    [mentionOptions, pickedRefIds],
  );

  // -- Gallery references (cross-scene) ------------------------------------
  // Each ref carries a ROLE that tells the model what to copy from it (pose
  // / identity / lighting / composition / general). This is what stops a
  // pose ref from leaking the original's clothing / props / other people
  // into the output. Defaults to 'general' for back-compat; the user picks
  // 'pose' for the most common case.
  type GalleryRefRole = 'general' | 'pose' | 'identity' | 'lighting' | 'composition';
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryPickIntent, setGalleryPickIntent] = useState<GalleryRefRole>(
    'general',
  );
  const [galleryRefs, setGalleryRefs] = useState<
    Array<{ url: string; label: string; role: GalleryRefRole }>
  >([]);
  const addGalleryRef = (url: string, role: GalleryRefRole = 'general') => {
    setGalleryRefs((prev) => {
      if (prev.some((r) => r.url === url)) return prev;
      const labelByRole: Record<GalleryRefRole, string> = {
        general: 'Galerie',
        pose: 'Pose',
        identity: 'Identité',
        lighting: 'Lumière',
        composition: 'Cadrage',
      };
      const sameRoleCount = prev.filter((r) => r.role === role).length + 1;
      return [
        ...prev,
        { url, label: `${labelByRole[role]} ${sameRoleCount}`, role },
      ];
    });
  };
  const removeGalleryRef = (url: string) =>
    setGalleryRefs((prev) => prev.filter((r) => r.url !== url));
  const updateGalleryRefRole = (url: string, role: GalleryRefRole) =>
    setGalleryRefs((prev) =>
      prev.map((r) => (r.url === url ? { ...r, role } : r)),
    );

  // -- Compiled preview ----------------------------------------------------
  const compiledInstruction = useMemo(() => {
    // Gallery refs always belong to the legend Nano Banana sees, regardless
    // of which tab is active. We surface their labels in the instruction so
    // the model knows there are extra anchor images coming.
    const galleryLabels = galleryRefs.map((g) => g.label);
    const hasPoseRef = galleryRefs.some((g) => g.role === 'pose');
    if (mode === 'reposition') {
      const base = compileRepositionInstruction({
        angle,
        distance,
        height,
        preserveSubjects,
        preserveSetting,
        preserveLighting,
        extra: repoExtra,
        hasPoseReference: hasPoseRef,
      });
      if (galleryLabels.length > 0) {
        return `${base}\nVisual reference images from other scenes follow this prompt — use them as anchors for lighting, color and posing if relevant: ${galleryLabels.join(', ')}.`;
      }
      return base;
    }
    return compileFreeEditInstruction({
      userPrompt: freePrompt,
      addedElementLabels: [
        ...pickedRefs.map((r) => `@${r.name}`),
        ...galleryLabels,
      ],
    });
  }, [
    mode,
    angle,
    distance,
    height,
    preserveSubjects,
    preserveSetting,
    preserveLighting,
    repoExtra,
    freePrompt,
    pickedRefs,
    galleryRefs,
  ]);

  const canSubmit =
    mode === 'reposition' ||
    freePrompt.trim().length > 0 ||
    pickedRefs.length > 0 ||
    galleryRefs.length > 0;

  const submit = async () => {
    setSubmitting(true);
    try {
      // Catalog refs (chars / locations) flow in BOTH modes — repositioning
      // a scene without giving the model the characters' photos was a bug:
      // identity drifted (test report 2026-04-30). They go in as 'identity'
      // refs so the typed prompt locks face/outfit/hair on the named subject.
      const catalogRefs = pickedRefs.map((r) => ({
        imageUrl: r.imageUrl as string,
        label: r.name,
        description:
          r.kind === 'character'
            ? 'Personnage (réf. visuelle)'
            : 'Lieu (réf. visuelle)',
        role: r.kind === 'character' ? ('identity' as const) : ('general' as const),
      }));
      const galleryRefsPayload = galleryRefs.map((g) => ({
        imageUrl: g.url,
        label: g.label,
        description: "Image d'une autre scène (référence visuelle)",
        role: g.role ?? ('general' as const),
      }));
      const refs = [...catalogRefs, ...galleryRefsPayload];

      const res = await editSceneImageAction({
        sceneId,
        projectId,
        frame,
        instruction: compiledInstruction,
        references: refs.length > 0 ? refs : undefined,
        aspectRatio: '9:16',
        // biome-ignore lint/suspicious/noExplicitAny: editorId narrowed server-side
        editorId: editorId as any,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      const newUrl = res?.data?.url;
      if (!newUrl) {
        toast.error('Pas de résultat — réessaye avec une instruction plus claire.');
        return;
      }
      onApplied(newUrl);
      toast.success('Variante éditée ajoutée');
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec de l\'édition');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="px-6 pt-6">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Wand2 className="size-4 text-primary" />
            Éditer l'image —{' '}
            <span className="text-muted-foreground">
              {frame === 'start' ? 'départ' : 'arrivée'}
            </span>
          </DialogTitle>
          <DialogDescription>
            Re-rend cette image avec un nouvel angle de caméra ou ajoute des
            éléments via un prompt libre. La variante éditée est ajoutée à la
            liste — l'originale reste accessible.
          </DialogDescription>
        </DialogHeader>

        {/* Tabs */}
        <div className="flex items-center gap-1 border-b bg-muted/20 px-6 py-2">
          <TabBtn active={mode === 'reposition'} onClick={() => setMode('reposition')}>
            <Camera className="mr-1 size-3.5" /> Repositionner
          </TabBtn>
          <TabBtn active={mode === 'free'} onClick={() => setMode('free')}>
            <Sparkles className="mr-1 size-3.5" /> Édition libre
          </TabBtn>
        </div>

        <div className="grid max-h-[60vh] gap-4 overflow-y-auto px-6 py-4 md:grid-cols-[180px_1fr]">
          {/* Source preview — sticky-ish reminder of what's being edited */}
          <div className="space-y-2">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
              Source
            </p>
            <div className="relative aspect-[9/16] w-full overflow-hidden rounded-md border bg-muted">
              <Image
                src={sourceUrl}
                alt="Source"
                fill
                sizes="180px"
                className="object-cover"
                unoptimized
              />
            </div>
            {editors.length > 0 && (
              <div className="space-y-1">
                <Label htmlFor="image-editor" className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  Moteur IA
                </Label>
                <select
                  id="image-editor"
                  className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                  value={editorId ?? ''}
                  onChange={(e) => setEditorId(e.target.value || undefined)}
                  disabled={submitting}
                >
                  {editors.map((ed) => (
                    <option key={ed.id} value={ed.id}>
                      {ed.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="min-w-0 space-y-3">
            {/* Dedicated "Pose à reproduire" slot — most frequent use of
                gallery refs in Reposition mode. We surface it above the
                camera form so the user finds it without hunting in the
                generic galerie. Picking here forces role='pose'. */}
            {mode === 'reposition' &&
              (() => {
                const poseRef = galleryRefs.find((r) => r.role === 'pose');
                return (
                  <div className="rounded-md border border-orange-500/40 bg-orange-500/5 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium">
                          Pose à reproduire{' '}
                          <span className="rounded bg-orange-500/30 px-1 text-[10px] uppercase tracking-wide">
                            optionnel
                          </span>
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          Pioche une image qui montre la posture / le regard /
                          l'expression à reproduire. Le modèle copie
                          uniquement la pose — pas les vêtements, pas les
                          accessoires, pas les autres personnes.
                        </p>
                      </div>
                      {poseRef ? (
                        <div className="flex items-center gap-2">
                          <div className="relative size-12 overflow-hidden rounded border bg-muted">
                            <Image
                              src={poseRef.url}
                              alt="Pose"
                              fill
                              sizes="48px"
                              className="object-cover"
                              unoptimized
                            />
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => removeGalleryRef(poseRef.url)}
                            disabled={submitting}
                            className="h-7 px-2 text-[11px]"
                          >
                            <X className="mr-1 size-3" />
                            Retirer
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setGalleryPickIntent('pose');
                            setGalleryOpen(true);
                          }}
                          disabled={submitting}
                          className="h-7 px-2 text-[11px]"
                        >
                          <Images className="mr-1 size-3" />
                          Choisir une pose
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })()}

            {mode === 'reposition' ? (
              <RepositionForm
                angle={angle}
                onAngleChange={setAngle}
                distance={distance}
                onDistanceChange={setDistance}
                height={height}
                onHeightChange={setHeight}
                preserveSubjects={preserveSubjects}
                onPreserveSubjectsChange={setPreserveSubjects}
                preserveSetting={preserveSetting}
                onPreserveSettingChange={setPreserveSetting}
                preserveLighting={preserveLighting}
                onPreserveLightingChange={setPreserveLighting}
                extra={repoExtra}
                onExtraChange={setRepoExtra}
                mentionOptions={mentionOptions}
                disabled={submitting}
              />
            ) : (
              <FreeEditForm
                prompt={freePrompt}
                onPromptChange={setFreePrompt}
                mentionOptions={mentionOptions}
                pickedRefIds={pickedRefIds}
                onTogglePickRef={togglePickRef}
                disabled={submitting}
              />
            )}

            {/* Gallery refs — universal, available in both tabs. The user
                can hand the model an image from another scene to anchor
                lighting / posing / decor. */}
            <div className="space-y-2 rounded-md border bg-muted/10 p-2">
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-1.5 text-xs font-medium">
                  <Images className="size-3.5 text-primary" />
                  Références depuis la galerie
                  {galleryRefs.length > 0 && (
                    <span className="rounded bg-primary/15 px-1 text-[10px] text-primary">
                      {galleryRefs.length}
                    </span>
                  )}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setGalleryPickIntent('general');
                    setGalleryOpen(true);
                  }}
                  disabled={submitting}
                  className="h-7 px-2 text-[11px]"
                >
                  <Images className="mr-1 size-3" />
                  Ajouter
                </Button>
              </div>
              <p className="text-[10px] text-muted-foreground">
                Pioche dans les images générées des autres scènes pour caler
                le rendu (ambiance, posture, lieu) sans relancer une scène
                entière.
              </p>
              {galleryRefs.length > 0 && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {galleryRefs.map((g) => (
                    <div
                      key={g.url}
                      className="group/galref space-y-1 rounded-md border bg-background p-1"
                    >
                      <div className="relative aspect-[9/16] overflow-hidden rounded bg-muted">
                        <Image
                          src={g.url}
                          alt={g.label}
                          fill
                          sizes="160px"
                          className="object-cover"
                          unoptimized
                        />
                        <span
                          className={cn(
                            'absolute left-1 top-1 rounded px-1 text-[9px] uppercase tracking-wide text-white',
                            roleBadgeColor(g.role),
                          )}
                        >
                          {roleLabelFr(g.role)}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeGalleryRef(g.url)}
                          className="absolute right-1 top-1 inline-flex size-5 items-center justify-center rounded-full bg-background/90 text-destructive opacity-0 transition group-hover/galref:opacity-100"
                          title="Retirer cette référence"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                      <select
                        value={g.role}
                        onChange={(e) =>
                          updateGalleryRefRole(g.url, e.target.value as GalleryRefRole)
                        }
                        disabled={submitting}
                        className="h-6 w-full rounded border bg-background px-1 text-[10px]"
                        title="Que doit-on copier de cette image ?"
                      >
                        <option value="general">Général (auto)</option>
                        <option value="pose">Pose / posture uniquement</option>
                        <option value="identity">Identité (visage + tenue)</option>
                        <option value="lighting">Éclairage / ambiance</option>
                        <option value="composition">Cadrage / composition</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Compiled instruction preview — what the model actually sees. */}
            <details className="rounded-md border bg-muted/10">
              <summary className="cursor-pointer px-3 py-2 text-xs font-medium">
                Instruction envoyée à l'IA{' '}
                <span className="ml-1 rounded bg-primary/15 px-1 text-[10px] text-primary">
                  aperçu
                </span>
              </summary>
              <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words border-t px-3 py-2 font-mono text-[11px] leading-relaxed">
                {compiledInstruction}
              </pre>
            </details>
          </div>
        </div>

        <DialogFooter className="flex items-center justify-between border-t bg-muted/20 px-6 py-3">
          <p className="text-[10px] text-muted-foreground">
            {editors.length > 0
              ? `Moteurs disponibles : ${editors.map((e) => e.label).join(' · ')}`
              : 'Aucun moteur configuré'}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <Button size="sm" onClick={submit} disabled={submitting || !canSubmit}>
              {submitting ? (
                <Spinner className="mr-1 size-3.5" />
              ) : (
                <Wand2 className="mr-1 size-3.5" />
              )}
              Éditer
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>

      {/* Cross-scene image picker. We capture the picked URL into local
          state — no auto-import on the source scene happens here, the
          picked image is used as a transient reference for THIS edit. */}
      <EpisodeImageGalleryDialog
        sceneId={sceneId}
        targetFrame={frame}
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        onPick={(url) => {
          addGalleryRef(url, galleryPickIntent);
          const roleLabel = {
            general: 'référence',
            pose: 'référence de pose',
            identity: 'référence d\'identité',
            lighting: 'référence d\'éclairage',
            composition: 'référence de cadrage',
          }[galleryPickIntent];
          toast.success(`${roleLabel.charAt(0).toUpperCase()}${roleLabel.slice(1)} ajoutée`);
        }}
      />
    </Dialog>
  );
}

// ===========================================================================
// Reposition tab
// ===========================================================================

interface RepositionFormProps {
  angle: CameraAngle;
  onAngleChange: (a: CameraAngle) => void;
  distance: CameraDistance;
  onDistanceChange: (d: CameraDistance) => void;
  height: CameraHeight;
  onHeightChange: (h: CameraHeight) => void;
  preserveSubjects: boolean;
  onPreserveSubjectsChange: (v: boolean) => void;
  preserveSetting: boolean;
  onPreserveSettingChange: (v: boolean) => void;
  preserveLighting: boolean;
  onPreserveLightingChange: (v: boolean) => void;
  extra: string;
  onExtraChange: (v: string) => void;
  /** Catalog (chars + locations) — drives @-mention autocomplete in the
   *  free-text "extra" textarea, same as the Free Edit tab. */
  mentionOptions: MentionOption[];
  disabled: boolean;
}

function RepositionForm(p: RepositionFormProps) {
  return (
    <div className="space-y-3">
      <ChipGroup
        label="Angle de caméra"
        value={p.angle}
        onChange={p.onAngleChange}
        options={Object.entries(ANGLE_LABELS) as [CameraAngle, string][]}
        disabled={p.disabled}
      />
      <ChipGroup
        label="Distance"
        value={p.distance}
        onChange={p.onDistanceChange}
        options={Object.entries(DISTANCE_LABELS) as [CameraDistance, string][]}
        disabled={p.disabled}
      />
      <ChipGroup
        label="Hauteur"
        value={p.height}
        onChange={p.onHeightChange}
        options={Object.entries(HEIGHT_LABELS) as [CameraHeight, string][]}
        disabled={p.disabled}
      />

      <div className="rounded-md border bg-muted/10 p-2 text-xs">
        <p className="mb-1.5 font-medium">À conserver</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <CheckRow
            label="Personnages (visage / tenue)"
            checked={p.preserveSubjects}
            onChange={p.onPreserveSubjectsChange}
            disabled={p.disabled}
          />
          <CheckRow
            label="Décor / fond"
            checked={p.preserveSetting}
            onChange={p.onPreserveSettingChange}
            disabled={p.disabled}
          />
          <CheckRow
            label="Lumière / ambiance"
            checked={p.preserveLighting}
            onChange={p.onPreserveLightingChange}
            disabled={p.disabled}
          />
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor="repo-extra" className="text-xs">
          Notes additionnelles (optionnel)
        </Label>
        <MentionTextarea
          id="repo-extra"
          value={p.extra}
          onChange={p.onExtraChange}
          options={p.mentionOptions}
          placeholder="Ex : @Marie un peu plus inquiète, lumière dorée du soir, plan plus serré sur les mains."
          rows={2}
          disabled={p.disabled}
          className="text-xs"
        />
        <p className="text-[10px] text-muted-foreground">
          Tape <code>@</code> pour mentionner un personnage / lieu du catalogue.
        </p>
      </div>
    </div>
  );
}

// ===========================================================================
// Free edit tab
// ===========================================================================

interface FreeEditFormProps {
  prompt: string;
  onPromptChange: (v: string) => void;
  mentionOptions: MentionOption[];
  pickedRefIds: string[];
  onTogglePickRef: (id: string) => void;
  disabled: boolean;
}

function FreeEditForm(p: FreeEditFormProps) {
  const characters = p.mentionOptions.filter(
    (m) => m.kind === 'character' && m.imageUrl,
  );
  const locations = p.mentionOptions.filter(
    (m) => m.kind === 'location' && m.imageUrl,
  );
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor="free-prompt" className="text-xs">
          Prompt d'édition
        </Label>
        <MentionTextarea
          id="free-prompt"
          value={p.prompt}
          onChange={p.onPromptChange}
          options={p.mentionOptions}
          placeholder={
            'Ex : "ajouter @Marie debout à droite, l\'air amusée", ' +
            '"changer la lumière en lumière dorée du coucher de soleil", ' +
            '"remplacer le décor par un café parisien"'
          }
          rows={4}
          disabled={p.disabled}
          className="text-xs"
        />
        <p className="text-[10px] text-muted-foreground">
          Décris le changement en français ou en anglais. La consigne est
          envoyée telle quelle au modèle, qui ne touche QUE ce que tu décris.
        </p>
      </div>

      {(characters.length > 0 || locations.length > 0) && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium">
            <UserPlus className="size-3.5 text-primary" />
            Éléments à insérer (réfs visuelles)
          </div>
          <p className="text-[10px] text-muted-foreground">
            Coche les personnages / lieux que tu veux ajouter — leurs photos
            de référence seront fournies au modèle pour qu'il les rende à
            l'identique.
          </p>
          {characters.length > 0 && (
            <RefGrid
              title="Personnages"
              items={characters}
              picked={p.pickedRefIds}
              onToggle={p.onTogglePickRef}
              disabled={p.disabled}
            />
          )}
          {locations.length > 0 && (
            <RefGrid
              title="Lieux"
              items={locations}
              picked={p.pickedRefIds}
              onToggle={p.onTogglePickRef}
              disabled={p.disabled}
            />
          )}
        </div>
      )}
    </div>
  );
}

function RefGrid({
  title,
  items,
  picked,
  onToggle,
  disabled,
}: {
  title: string;
  items: MentionOption[];
  picked: string[];
  onToggle: (id: string) => void;
  disabled: boolean;
}) {
  return (
    <div>
      <p className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">
        {title}
      </p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {items.map((item) => {
          const isPicked = picked.includes(item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onToggle(item.id)}
              disabled={disabled}
              className={cn(
                'group relative aspect-square overflow-hidden rounded-md border-2 bg-muted transition',
                isPicked
                  ? 'border-primary ring-2 ring-primary/40'
                  : 'border-transparent hover:border-muted-foreground/40',
              )}
              title={item.name}
            >
              {item.imageUrl ? (
                <Image
                  src={item.imageUrl}
                  alt={item.name}
                  fill
                  sizes="120px"
                  className="object-cover"
                  unoptimized
                />
              ) : (
                <div className="flex h-full items-center justify-center text-[10px] text-muted-foreground">
                  ?
                </div>
              )}
              <span className="absolute inset-x-0 bottom-0 truncate bg-background/80 px-1 py-0.5 text-[10px] backdrop-blur">
                @{item.name}
              </span>
              {isPicked && (
                <span className="absolute right-1 top-1 inline-flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Check className="size-2.5" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ===========================================================================
// Tiny presentational helpers
// ===========================================================================

function TabBtn({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center rounded-md px-3 py-1.5 text-xs font-medium transition',
        active
          ? 'bg-primary text-primary-foreground'
          : 'text-muted-foreground hover:bg-background',
      )}
    >
      {children}
    </button>
  );
}

function ChipGroup<T extends string>({
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: [T, string][];
  disabled: boolean;
}) {
  return (
    <div>
      <p className="mb-1 text-[11px] uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <div className="flex flex-wrap gap-1">
        {options.map(([v, l]) => (
          <button
            key={v}
            type="button"
            disabled={disabled}
            onClick={() => onChange(v)}
            className={cn(
              'rounded-full border px-2.5 py-0.5 text-[11px] transition',
              value === v
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-muted-foreground hover:bg-muted',
              disabled && 'opacity-50',
            )}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

function CheckRow({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled: boolean;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
        className="size-3.5 cursor-pointer"
      />
      {label}
    </label>
  );
}

// Role helpers — keep label + color in one place so the badge UI stays in
// sync with the dropdown options.
function roleLabelFr(
  role: 'general' | 'pose' | 'identity' | 'lighting' | 'composition',
): string {
  switch (role) {
    case 'pose':
      return 'Pose';
    case 'identity':
      return 'Identité';
    case 'lighting':
      return 'Lumière';
    case 'composition':
      return 'Cadrage';
    case 'general':
    default:
      return 'Général';
  }
}
function roleBadgeColor(
  role: 'general' | 'pose' | 'identity' | 'lighting' | 'composition',
): string {
  switch (role) {
    case 'pose':
      return 'bg-orange-500/80';
    case 'identity':
      return 'bg-blue-500/80';
    case 'lighting':
      return 'bg-yellow-500/80';
    case 'composition':
      return 'bg-purple-500/80';
    case 'general':
    default:
      return 'bg-muted-foreground/70';
  }
}
