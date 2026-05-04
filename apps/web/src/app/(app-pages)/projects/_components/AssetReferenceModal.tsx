'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  describeCharacterAction,
  generateAssetReferenceAction,
  updateCharacterAction,
  updateLocationAction,
} from '@/data/user/projects';
import {
  syncToKlingLibraryAction,
  unlinkFromKlingLibraryAction,
} from '@/data/user/kling-elements';
import { cn } from '@/lib/utils';
import {
  Check,
  ImagePlus,
  MapPin,
  Sparkles,
  Upload,
  User,
} from 'lucide-react';
import Image from 'next/image';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { resizeImageToDataUrl } from './lib/resize-image';

// Upper bound only to avoid feeding huge RAW files into Canvas.
// The resizer (1024 px JPEG q=0.85) takes care of bringing the data URL
// well under the server-action body cap regardless of source size.
const MAX_BYTES = 50 * 1024 * 1024;

export interface AssetReferenceTarget {
  kind: 'character' | 'location';
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  visualDescriptor: string | null;
  /** Set when the asset has been pushed to the Kling Element Library.
   *  Drives the "Sync / Unlink" button state in the modal footer. */
  klingElementId?: string | null;
}

interface AssetReferenceModalProps {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: AssetReferenceTarget | null;
  /** Called after successful save with the new image URL. */
  onSaved: (target: AssetReferenceTarget, imageUrl: string) => void;
}

/**
 * Two-mode reference photo creator.
 *   - Upload : pick a file from disk.
 *   - Générer IA : Nano Banana Pro renders 1-4 portraits / location plates
 *     from the asset's description (editable). User picks one.
 *
 * Saves via updateCharacterAction or updateLocationAction depending on kind.
 */
export function AssetReferenceModal({
  projectId,
  open,
  onOpenChange,
  target,
  onSaved,
}: AssetReferenceModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visualDescriptor, setVisualDescriptor] = useState('');
  const [tab, setTab] = useState<'upload' | 'generate'>('upload');
  const [pickedImage, setPickedImage] = useState<string | null>(null);
  const [aiVariants, setAiVariants] = useState<string[]>([]);
  const [count, setCount] = useState(2);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isKlingSyncing, setIsKlingSyncing] = useState(false);
  const [klingElementId, setKlingElementId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const syncToKling = async () => {
    if (!target) return;
    setIsKlingSyncing(true);
    try {
      const res = await syncToKlingLibraryAction({
        catalogId: target.id,
        catalog: target.kind === 'character' ? 'characters' : 'locations',
      });
      const id = res?.data?.elementId ?? null;
      setKlingElementId(id);
      toast.success(
        res?.data?.alreadySynced
          ? 'Déjà synchronisé avec Kling Library.'
          : 'Synchronisé avec Kling Library.',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec de la sync.');
    } finally {
      setIsKlingSyncing(false);
    }
  };

  const unlinkKling = async () => {
    if (!target) return;
    setIsKlingSyncing(true);
    try {
      await unlinkFromKlingLibraryAction({
        catalogId: target.id,
        catalog: target.kind === 'character' ? 'characters' : 'locations',
      });
      setKlingElementId(null);
      toast.success('Délié de Kling Library.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec de la déliaison.');
    } finally {
      setIsKlingSyncing(false);
    }
  };

  // Reset on open with a fresh target.
  // (Dialog onOpenChange is enough — when closing we reset for next time.)
  const reset = () => {
    setName('');
    setDescription('');
    setVisualDescriptor('');
    setTab('upload');
    setPickedImage(null);
    setAiVariants([]);
    setCount(2);
  };

  // Sync local form state when target changes.
  const lastIdRef = useRef<string | null>(null);
  if (target && target.id !== lastIdRef.current) {
    lastIdRef.current = target.id;
    setName(target.name);
    setDescription(target.description);
    setVisualDescriptor(target.visualDescriptor ?? '');
    setPickedImage(target.imageUrl);
    setKlingElementId(target.klingElementId ?? null);
    if (!target.imageUrl) setTab('generate');
  }

  const close = () => {
    onOpenChange(false);
    setTimeout(reset, 200);
  };

  const onFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Ce n\'est pas une image');
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error('Image > 50 Mo — file too big to handle.');
      return;
    }
    // Resize client-side: 1024px on the longest side, JPEG q=0.85.
    // Keeps the data URL well below the server-action body limit and
    // is plenty for character / location identity matching.
    setPickedImage(await resizeImageToDataUrl(file));
  };

  const generate = async () => {
    if (!target) return;
    if (!description.trim() && !name.trim()) {
      toast.error('Décris l\'asset (au moins quelques mots) avant de générer.');
      return;
    }
    setIsGenerating(true);
    setAiVariants([]);
    try {
      const res = await generateAssetReferenceAction({
        kind: target.kind,
        name: name.trim() || target.name,
        description: description.trim(),
        count,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      const variants = res?.data?.variants ?? [];
      setAiVariants(variants);
      if (variants[0]) setPickedImage(variants[0]);
      toast.success(`${variants.length} variante(s) générée(s)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec');
    } finally {
      setIsGenerating(false);
    }
  };

  const save = async () => {
    if (!target) return;
    if (!pickedImage) {
      toast.error('Sélectionne ou génère une image avant d\'enregistrer.');
      return;
    }
    setIsSaving(true);
    try {
      const action =
        target.kind === 'character'
          ? updateCharacterAction
          : updateLocationAction;
      const res = await action({
        id: target.id,
        projectId,
        name: name.trim(),
        description: description.trim(),
        imageUrl: pickedImage,
        visualDescriptor: visualDescriptor.trim() || null,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      onSaved(target, pickedImage);
      toast.success('Référence enregistrée');
      close();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec');
    } finally {
      setIsSaving(false);
    }
  };

  if (!target) return null;
  const KindIcon = target.kind === 'character' ? User : MapPin;
  const kindLabel = target.kind === 'character' ? 'personnage' : 'lieu';

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KindIcon className="size-4 text-primary" />
            Référence pour le {kindLabel} : <span className="font-mono">@{target.name}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-[260px_1fr]">
          {/* Preview pane */}
          <div className="space-y-3">
            <div className="relative aspect-[9/16] overflow-hidden rounded-md border bg-muted">
              {pickedImage ? (
                <Image
                  src={pickedImage}
                  alt={target.name}
                  fill
                  sizes="260px"
                  className="object-cover"
                  unoptimized
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
                  <ImagePlus className="size-8" />
                  <span className="text-xs">Aucune image</span>
                </div>
              )}
            </div>
          </div>

          {/* Form pane */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="asset-name">Nom</Label>
                <Input
                  id="asset-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="asset-visual-desc">Description visuelle (IA)</Label>
                  <Button
                    variant="outline"
                    size="sm"
                    className={cn(
                      'h-7 gap-1.5 text-[10px] transition-all shadow-sm',
                      !pickedImage
                        ? 'opacity-50 cursor-not-allowed bg-muted/50'
                        : 'hover:bg-primary/10 hover:text-primary hover:border-primary/50 border-primary/20 bg-primary/5 text-primary/80',
                    )}
                    disabled={!pickedImage || isAnalyzing}
                    onClick={async () => {
                      if (!pickedImage) return;
                      setIsAnalyzing(true);
                      try {
                        const res = await describeCharacterAction({
                          id: target.id,
                          kind: target.kind,
                          imageUrl: pickedImage,
                          name,
                        });
                        if (res?.data?.descriptor) {
                          setVisualDescriptor(res.data.descriptor);
                          toast.success('Description générée !');
                        } else if (res?.serverError) {
                          toast.error(res.serverError);
                        }
                      } catch (err) {
                        toast.error(
                          err instanceof Error ? err.message : 'Échec analyse',
                        );
                      } finally {
                        setIsAnalyzing(false);
                      }
                    }}
                  >
                    {isAnalyzing ? (
                      <Spinner className="size-3" />
                    ) : (
                      <Sparkles className="size-3" />
                    )}
                    Baguette magique
                  </Button>
                </div>
                <Input
                  id="asset-visual-desc"
                  value={visualDescriptor}
                  onChange={(e) => setVisualDescriptor(e.target.value)}
                  placeholder="Description physique courte (ex: homme âgé avec chapeau)..."
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="asset-desc">Notes / Biographie</Label>
                <Textarea
                  id="asset-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  placeholder={
                    target.kind === 'character'
                      ? 'femme 30 ans, rousse, veste jean, regard déterminé'
                      : 'petit café parisien, néons chauds, rue pavée derrière la vitrine'
                  }
                />
              </div>
            </div>

            <Tabs value={tab} onValueChange={(v) => setTab(v as 'upload' | 'generate')}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="upload" className="gap-1.5">
                  <Upload className="size-3.5" /> Importer
                </TabsTrigger>
                <TabsTrigger value="generate" className="gap-1.5">
                  <Sparkles className="size-3.5" /> Générer avec IA
                </TabsTrigger>
              </TabsList>

              <TabsContent value="upload" className="mt-3 space-y-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex h-24 w-full flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-muted-foreground/30 text-muted-foreground transition hover:border-primary/60 hover:text-primary"
                >
                  <Upload className="size-5" />
                  <span className="text-xs">Choisir un fichier (auto-redimensionné)</span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onFile(f);
                    e.target.value = '';
                  }}
                />
              </TabsContent>

              <TabsContent value="generate" className="mt-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <CountPicker count={count} onChange={setCount} disabled={isGenerating} />
                  <Button
                    type="button"
                    size="sm"
                    onClick={generate}
                    disabled={isGenerating}
                  >
                    {isGenerating ? (
                      <Spinner className="mr-1 size-3.5" />
                    ) : (
                      <Sparkles className="mr-1 size-3.5" />
                    )}
                    Générer
                  </Button>
                </div>
                {aiVariants.length > 0 ? (
                  <div className="grid grid-cols-4 gap-1.5">
                    {aiVariants.map((url) => {
                      const selected = url === pickedImage;
                      return (
                        <button
                          key={url.slice(0, 64)}
                          type="button"
                          onClick={() => setPickedImage(url)}
                          className={cn(
                            'relative aspect-[9/16] overflow-hidden rounded-md border-2 transition',
                            selected
                              ? 'border-primary ring-2 ring-primary/40'
                              : 'border-transparent hover:border-muted-foreground/30',
                          )}
                        >
                          <Image
                            src={url}
                            alt="Variante"
                            fill
                            sizes="80px"
                            className="object-cover"
                            unoptimized
                          />
                          {selected && (
                            <span className="absolute right-1 top-1 inline-flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                              <Check className="size-2.5" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    Modifie la description ci-dessus puis clique sur Générer.
                  </p>
                )}
              </TabsContent>
            </Tabs>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              {pickedImage && (
                <Button
                  type="button"
                  variant={klingElementId ? 'outline' : 'secondary'}
                  size="sm"
                  onClick={klingElementId ? unlinkKling : syncToKling}
                  disabled={isKlingSyncing || isSaving}
                  title={
                    klingElementId
                      ? `Lié à Kling Library (id ${klingElementId})`
                      : 'Pousser ce visuel dans la Kling Element Library pour qu\'il soit réutilisé en cache (element_list)'
                  }
                  className="mr-auto"
                >
                  {isKlingSyncing ? (
                    <Spinner className="mr-1 size-3.5" />
                  ) : null}
                  {klingElementId
                    ? 'Délier de Kling Library'
                    : 'Synchroniser avec Kling Library'}
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={close} disabled={isSaving}>
                Annuler
              </Button>
              <Button
                type="button"
                onClick={save}
                disabled={isSaving || !pickedImage}
              >
                {isSaving ? (
                  <>
                    <Spinner className="mr-1 size-3.5" /> Enregistrement…
                  </>
                ) : (
                  'Enregistrer'
                )}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CountPicker({
  count,
  onChange,
  disabled,
}: {
  count: number;
  onChange: (n: number) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center gap-1 rounded-md border bg-muted/20 p-0.5">
      <span className="px-1.5 text-[10px] uppercase text-muted-foreground">
        N
      </span>
      {[1, 2, 3, 4].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          disabled={disabled}
          className={cn(
            'rounded px-2 py-0.5 text-xs tabular-nums transition',
            count === n
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-background',
            disabled && 'opacity-50',
          )}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

