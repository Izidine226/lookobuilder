'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@/components/ui/resizable';
import { Spinner } from '@/components/ui/spinner';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import { saveSceneAction } from '@/data/user/storyboards';
import type { ScenePayload } from '../_domain/scene-payload';
import {
  Boxes,
  Clapperboard,
  FilmIcon,
  MapPin,
  Plus,
  Save,
  ScrollText,
  Split,
  Users,
} from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';
import { useMemo, useReducer, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  defaultDirectionGenerator,
  type DirectionGenerator,
} from '../_domain/direction-generator';
import {
  defaultImageGenerator,
  type ImageGenerator,
} from '../_domain/image-generator';
import { geminiScriptGenerator } from '../_domain/gemini-script-generator';
import { geminiShotDecomposer } from '../_domain/gemini-shot-decomposer';
import { ActionCostHint } from '../../_components/ActionCostHint';
import type { ScriptGenerator } from '../_domain/script-generator';
import type { ShotDecomposer } from '../_domain/shot-decomposer';
import { initialScene, sceneReducer } from '../_domain/scene-reducer';
import type { Scene } from '../_domain/types';
import { CatalogGrid } from './catalog-primitives';
import { SceneTimeline } from './SceneTimeline';
import { ScriptEditor } from './ScriptEditor';
import { ShotDirectionPanel } from './ShotDirectionPanel';
import { ShotEditor } from './ShotEditor';
import { TabBadge } from './TabBadge';

/**
 * Strip transient UI fields so the server action receives a DB-safe payload.
 */
function sceneToPayload(scene: Scene) {
  return {
    id: scene.id,
    title: scene.title,
    script: scene.script,
    locationId: scene.locationId,
    characters: scene.characters,
    locations: scene.locations,
    props: scene.props,
    shots: scene.shots.map((s) => ({
      id: s.id,
      order: s.order,
      dialogue: s.dialogue,
      characterIds: s.characterIds,
      propIds: s.propIds,
      direction: s.direction,
      variantCount: s.variantCount,
      variants: s.variants,
      selectedVariantId: s.selectedVariantId,
      status: s.status,
    })),
  };
}

interface SceneBuilderProps {
  /**
   * Injected for DIP: tests / future backends pass real generators here.
   * Defaults to mocks so the page works out-of-the-box.
   */
  imageGenerator?: ImageGenerator;
  directionGenerator?: DirectionGenerator;
  scriptGenerator?: ScriptGenerator;
  shotDecomposer?: ShotDecomposer;
  /**
   * When provided, seeds the reducer with an existing scene (edit mode).
   * Otherwise a fresh empty scene is created.
   */
  initialSceneState?: import('../_domain/types').Scene;
  /**
   * Optional custom save handler. Receives the serialized payload.
   * Default: delegates to saveSceneAction (writes to the user's default series).
   */
  onSave?: (payload: ScenePayload) => Promise<void> | void;
}

export function SceneBuilder({
  imageGenerator = defaultImageGenerator,
  directionGenerator = defaultDirectionGenerator,
  scriptGenerator = geminiScriptGenerator,
  shotDecomposer = geminiShotDecomposer,
  initialSceneState,
  onSave,
}: SceneBuilderProps) {
  const [isDecomposing, setIsDecomposing] = useState(false);
  const [targetShotCount, setTargetShotCount] = useState(5);
  const [scene, dispatch] = useReducer(sceneReducer, undefined, () =>
    initialSceneState ?? initialScene(crypto.randomUUID()),
  );
  const toastRef = useRef<string | number | undefined>(undefined);

  const { execute: defaultSave, status: defaultSaveStatus } = useAction(
    saveSceneAction,
    {
      onExecute: () => {
        toastRef.current = toast.loading('Sauvegarde…');
      },
      onSuccess: () => {
        toast.success('Scène sauvegardée', { id: toastRef.current });
        toastRef.current = undefined;
      },
      onError: ({ error }) => {
        toast.error(error.serverError ?? 'Échec de la sauvegarde', {
          id: toastRef.current,
        });
        toastRef.current = undefined;
      },
    },
  );
  const [isCustomSaving, setIsCustomSaving] = useState(false);
  const saveStatus = onSave
    ? isCustomSaving
      ? 'executing'
      : 'idle'
    : defaultSaveStatus;

  const triggerSave = async () => {
    const payload = sceneToPayload(scene);
    if (!onSave) {
      defaultSave({ scene: payload });
      return;
    }
    setIsCustomSaving(true);
    const loading = toast.loading('Sauvegarde…');
    try {
      await onSave(payload);
      toast.success('Scène sauvegardée', { id: loading });
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Échec de la sauvegarde',
        { id: loading },
      );
    } finally {
      setIsCustomSaving(false);
    }
  };

  const selectedLocation = useMemo(
    () => scene.locations.find((l) => l.id === scene.locationId) ?? null,
    [scene.locations, scene.locationId],
  );

  const autoFillDirection = async (shotId: string) => {
    const shot = scene.shots.find((s) => s.id === shotId);
    if (!shot) return;
    try {
      const direction = await directionGenerator.propose({
        script: scene.script,
        dialogue: shot.dialogue,
        characters: scene.characters.filter((c) => shot.characterIds.includes(c.id)),
        props: scene.props.filter((p) => shot.propIds.includes(p.id)),
        location: selectedLocation,
        priorDirection: shot.direction,
      });
      dispatch({ type: 'updateShotDirection', id: shotId, direction });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Auto-direction échouée');
    }
  };

  const generateForShot = async (shotId: string) => {
    const shot = scene.shots.find((s) => s.id === shotId);
    if (!shot) return;

    dispatch({ type: 'setShotStatus', id: shotId, status: 'generating' });
    try {
      const variants = await imageGenerator.generate({
        count: shot.variantCount,
        script: scene.script,
        dialogue: shot.dialogue,
        direction: shot.direction,
        characters: scene.characters.filter((c) => shot.characterIds.includes(c.id)),
        props: scene.props.filter((p) => shot.propIds.includes(p.id)),
        location: selectedLocation,
      });
      dispatch({ type: 'setShotVariants', id: shotId, variants });
    } catch (err) {
      dispatch({ type: 'setShotStatus', id: shotId, status: 'error' });
      toast.error(err instanceof Error ? err.message : 'Generation failed');
    }
  };

  const decomposeScene = async () => {
    if (!scene.script.trim()) {
      toast.error('Écris d\'abord un script dans l\'onglet Script.');
      return;
    }
    if (scene.characters.length === 0) {
      toast.error('Ajoute au moins un personnage avant de décomposer.');
      return;
    }
    const overwrite =
      scene.shots.length === 0 ||
      confirm(
        `Cela va remplacer les ${scene.shots.length} shot(s) existants par la décomposition IA. Continuer ?`,
      );
    if (!overwrite) return;

    setIsDecomposing(true);
    const loading = toast.loading('Décomposition en prises…');
    try {
      const drafts = await shotDecomposer.decompose({
        script: scene.script,
        characters: scene.characters,
        locations: scene.locations,
        props: scene.props,
        targetShotCount,
      });
      if (drafts.length === 0) {
        toast.error('Le modèle n\'a retourné aucune prise.', { id: loading });
        return;
      }
      dispatch({ type: 'replaceShotsFromDrafts', drafts });
      toast.success(`${drafts.length} prise(s) générée(s)`, { id: loading });
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Décomposition échouée',
        { id: loading },
      );
    } finally {
      setIsDecomposing(false);
    }
  };

  const shotCount = scene.shots.length;
  const selectedVariantCount = scene.shots.filter((s) => s.selectedVariantId).length;
  const activeLocationName = selectedLocation?.name ?? 'aucun lieu';

  return (
    // Fill the remaining viewport height under the (app-pages) header.
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      {/* ─── Top bar ─────────────────────────────────────────────── */}
      <header className="flex shrink-0 items-center gap-3 border-b bg-background/80 px-4 py-3 backdrop-blur">
        <FilmIcon className="size-5 text-primary" />
        <Input
          aria-label="Titre de la scène"
          placeholder="Nouvelle scène — sans titre"
          value={scene.title}
          onChange={(e) => dispatch({ type: 'setTitle', title: e.target.value })}
          className="max-w-md border-none bg-transparent text-lg font-semibold focus-visible:ring-0 focus-visible:ring-offset-0"
        />

        <div className="ml-4 hidden items-center gap-4 text-xs text-muted-foreground md:flex">
          <Stat label="Lieu actif" value={activeLocationName} />
          <Stat label="Personnages" value={scene.characters.length} />
          <Stat label="Objets" value={scene.props.length} />
          <Stat
            label="Shots"
            value={`${shotCount} (${selectedVariantCount} choisis)`}
          />
        </div>

        <div className="ml-auto">
          <Button
            type="button"
            onClick={triggerSave}
            disabled={saveStatus === 'executing'}
            size="sm"
          >
            {saveStatus === 'executing' ? (
              <>
                <Spinner className="mr-2 size-4" /> Sauvegarde…
              </>
            ) : (
              <>
                <Save className="mr-2 size-4" /> Sauvegarder
              </>
            )}
          </Button>
        </div>
      </header>

      {/* ─── Main 2-pane dashboard ──────────────────────────────── */}
      <ResizablePanelGroup direction="horizontal" className="flex-1">
        {/* LEFT — Script & catalogs (tabs) */}
        <ResizablePanel defaultSize={34} minSize={22} maxSize={50}>
          <Tabs defaultValue="script" className="flex h-full flex-col">
            <TabsList className="m-2 grid w-auto grid-cols-5">
              <TabsTrigger value="script" className="gap-1.5">
                <ScrollText className="size-3.5" /> Script
              </TabsTrigger>
              <TabsTrigger value="locations" className="gap-1.5">
                <MapPin className="size-3.5" /> Lieux
                <TabBadge count={scene.locations.length} />
              </TabsTrigger>
              <TabsTrigger value="characters" className="gap-1.5">
                <Users className="size-3.5" /> Perso.
                <TabBadge count={scene.characters.length} />
              </TabsTrigger>
              <TabsTrigger value="props" className="gap-1.5">
                <Boxes className="size-3.5" /> Objets
                <TabBadge count={scene.props.length} />
              </TabsTrigger>
              <TabsTrigger value="direction" className="gap-1.5">
                <Clapperboard className="size-3.5" /> Direction
              </TabsTrigger>
            </TabsList>

            <TabsContent
              value="script"
              className="flex-1 overflow-hidden px-4 pb-4"
            >
              <ScriptEditor
                value={scene.script}
                onChange={(script) => dispatch({ type: 'setScript', script })}
                characters={scene.characters}
                locations={scene.locations}
                props={scene.props}
                scriptGenerator={scriptGenerator}
              />
            </TabsContent>

            <TabsContent
              value="locations"
              className="flex-1 overflow-y-auto px-4 pb-4"
            >
              <CatalogGrid
                entities={scene.locations}
                typeLabel="Lieu"
                categories={['Auto', 'Intérieur', 'Extérieur', 'Urbain', 'Nature']}
                factory={({ id, name, imageUrl, description, category }) => ({
                  id,
                  name,
                  description: description ?? '',
                  imageUrl,
                  category,
                })}
                selectedId={scene.locationId}
                onSelect={(id) => dispatch({ type: 'selectLocation', id })}
                onAddBulk={(locations) =>
                  dispatch({ type: 'addLocationsBulk', locations })
                }
                onUpdate={(id, patch) =>
                  dispatch({ type: 'updateLocation', id, patch })
                }
                onRemove={(id) => dispatch({ type: 'removeLocation', id })}
              />
            </TabsContent>

            <TabsContent
              value="characters"
              className="flex-1 overflow-y-auto px-4 pb-4"
            >
              <CatalogGrid
                entities={scene.characters}
                typeLabel="Personnage"
                categories={['Auto', 'Principal', 'Secondaire', 'Figurant']}
                factory={({ id, name, imageUrl, description, category }) => ({
                  id,
                  name,
                  description: description ?? '',
                  imageUrl,
                  category,
                })}
                onAddBulk={(characters) =>
                  dispatch({ type: 'addCharactersBulk', characters })
                }
                onUpdate={(id, patch) =>
                  dispatch({ type: 'updateCharacter', id, patch })
                }
                onRemove={(id) => dispatch({ type: 'removeCharacter', id })}
              />
            </TabsContent>

            <TabsContent
              value="props"
              className="flex-1 overflow-y-auto px-4 pb-4"
            >
              <CatalogGrid
                entities={scene.props}
                typeLabel="Objet"
                factory={({ id, name, imageUrl, description, category }) => ({
                  id,
                  name,
                  description: description ?? '',
                  imageUrl,
                  category,
                })}
                onAddBulk={(props) => dispatch({ type: 'addPropsBulk', props })}
                onUpdate={(id, patch) => dispatch({ type: 'updateProp', id, patch })}
                onRemove={(id) => dispatch({ type: 'removeProp', id })}
              />
            </TabsContent>

            <TabsContent
              value="direction"
              className="flex-1 overflow-y-auto px-4 pb-4"
            >
              {scene.shots.length === 0 ? (
                <p className="rounded-md border border-dashed border-muted-foreground/30 bg-muted/20 px-3 py-6 text-center text-xs text-muted-foreground">
                  Ajoutez un shot à droite pour régler sa direction.
                </p>
              ) : (
                <div className="space-y-5">
                  {scene.shots.map((shot) => (
                    <div key={shot.id} className="space-y-2 rounded-md border bg-muted/20 p-3">
                      <p className="text-sm font-semibold">Shot {shot.order}</p>
                      <ShotDirectionPanel
                        shot={shot}
                        onDirectionChange={(direction) =>
                          dispatch({
                            type: 'updateShotDirection',
                            id: shot.id,
                            direction,
                          })
                        }
                        onAutoFillDirection={() => autoFillDirection(shot.id)}
                      />
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </ResizablePanel>

        <ResizableHandle withHandle />

        {/* RIGHT — Shots (main) + Timeline (compact strip) */}
        <ResizablePanel defaultSize={66} minSize={50}>
          <ResizablePanelGroup direction="vertical">
            {/* Shots zone */}
            <ResizablePanel defaultSize={72} minSize={40}>
              <div className="flex h-full flex-col">
                <div className="flex shrink-0 items-center justify-between border-b px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold">Shots</h2>
                    <span className="text-xs text-muted-foreground">
                      {shotCount === 0
                        ? 'aucun shot'
                        : `${shotCount} shot${shotCount > 1 ? 's' : ''}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="hidden items-center gap-1.5 sm:flex">
                      <span className="text-[11px] text-muted-foreground">
                        Prises&nbsp;:
                      </span>
                      <Input
                        type="number"
                        min={1}
                        max={10}
                        value={targetShotCount}
                        onChange={(e) =>
                          setTargetShotCount(
                            Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                          )
                        }
                        className="h-8 w-14 text-center"
                        aria-label="Nombre de prises à générer"
                        disabled={isDecomposing}
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={decomposeScene}
                      disabled={isDecomposing}
                      title="Décomposer le script en prises via Gemini"
                    >
                      {isDecomposing ? (
                        <>
                          <Spinner className="mr-1 size-3.5" /> IA…
                        </>
                      ) : (
                        <>
                          <Split className="mr-1 size-3.5" /> Décomposer ({targetShotCount})
                        </>
                      )}
                      <ActionCostHint feature="decompose_shots" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => dispatch({ type: 'addShot' })}
                    >
                      <Plus className="mr-1 size-3.5" /> Ajouter un shot
                    </Button>
                  </div>
                </div>

                <div className="flex-1 space-y-4 overflow-y-auto p-4">
                  {scene.shots.length === 0 ? (
                    <EmptyShotsState onAdd={() => dispatch({ type: 'addShot' })} />
                  ) : (
                    scene.shots.map((shot) => (
                      <ShotEditor
                        key={shot.id}
                        shot={shot}
                        characters={scene.characters}
                        props={scene.props}
                        onDialogueChange={(dialogue) =>
                          dispatch({
                            type: 'updateShotDialogue',
                            id: shot.id,
                            dialogue,
                          })
                        }
                        onToggleCharacter={(characterId) =>
                          dispatch({
                            type: 'toggleShotCharacter',
                            id: shot.id,
                            characterId,
                          })
                        }
                        onToggleProp={(propId) =>
                          dispatch({ type: 'toggleShotProp', id: shot.id, propId })
                        }
                        onVariantCountChange={(count) =>
                          dispatch({
                            type: 'setShotVariantCount',
                            id: shot.id,
                            count,
                          })
                        }
                        onGenerate={() => generateForShot(shot.id)}
                        onSelectVariant={(variantId) =>
                          dispatch({
                            type: 'selectShotVariant',
                            id: shot.id,
                            variantId,
                          })
                        }
                        onVideoPatch={(video) =>
                          dispatch({ type: 'setShotVideo', id: shot.id, video })
                        }
                        onRemove={() => dispatch({ type: 'removeShot', id: shot.id })}
                      />
                    ))
                  )}
                </div>
              </div>
            </ResizablePanel>

            <ResizableHandle withHandle />

            {/* Timeline dock */}
            <ResizablePanel defaultSize={28} minSize={15} maxSize={50}>
              <div className="flex h-full flex-col">
                <div className="flex shrink-0 items-center justify-between border-b px-4 py-2">
                  <h2 className="text-sm font-semibold">Aperçu final</h2>
                  <span className="text-xs text-muted-foreground">
                    {selectedVariantCount}/{shotCount} shot
                    {shotCount > 1 ? 's' : ''} finalisé
                    {selectedVariantCount > 1 ? 's' : ''}
                  </span>
                </div>
                <div className="flex-1 overflow-y-auto p-3">
                  <SceneTimeline
                    variant="strip"
                    shots={scene.shots}
                    onMove={(fromIndex, toIndex) =>
                      dispatch({ type: 'reorderShots', fromIndex, toIndex })
                    }
                  />
                </div>
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small presentational helpers (SRP: top bar stats / empty state)
// ---------------------------------------------------------------------------

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex flex-col leading-tight">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground/70">
        {label}
      </span>
      <span className="truncate text-xs font-medium text-foreground">{value}</span>
    </div>
  );
}

function EmptyShotsState({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-muted-foreground/30 p-8 text-center">
      <FilmIcon className="size-8 text-muted-foreground/60" />
      <div className="space-y-1">
        <p className="text-sm font-medium">Aucun shot</p>
        <p className="text-xs text-muted-foreground">
          Ajoutez un shot pour commencer à cadrer la scène.
        </p>
      </div>
      <Button type="button" size="sm" onClick={onAdd}>
        <Plus className="mr-1 size-3.5" /> Ajouter le premier shot
      </Button>
    </div>
  );
}
