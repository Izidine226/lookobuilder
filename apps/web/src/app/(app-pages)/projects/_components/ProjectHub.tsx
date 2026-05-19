'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { updateProjectAction } from '@/data/user/projects';
import { FilmIcon, MapPin, PlusCircle, ScrollText, Users, Video } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { toast } from 'sonner';
import type {
  ProjectCharacter,
  ProjectDetail,
  ProjectLocation,
} from '../_domain/types';
import { CatalogPhotoPanel } from './CatalogPhotoPanel';
import { ContinueStoryPanel } from './ContinueStoryPanel';
import { EpisodesList } from './EpisodesList';
import { ProjectVideoCatalogPanel } from './ProjectVideoCatalogPanel';
import { StylePicker } from './StylePicker';

/**
 * Hub central d'un projet. Onglets :
 *   - Épisodes, Personnages, Lieux, Vidéos (catalogue), Continuer, Histoire.
 */
export function ProjectHub({ initialDetail }: { initialDetail: ProjectDetail }) {
  const [detail, setDetail] = useState(initialDetail);

  // Re-sync local state when the server component re-fetches (e.g. after a
  // router.refresh() following an episode/character mutation). Without this
  // effect, useState(initialDetail) would freeze on the very first prop and
  // mutations made via server actions would silently fail to appear.
  useEffect(() => {
    setDetail(initialDetail);
  }, [initialDetail]);

  // Only include entries whose imageUrl is an HTTPS link. Legacy rows
  // saved before persistCatalogImageUrl() still carry raw data URLs in DB
  // and would blow up the RSC payload size — they'll re-appear in the
  // library after the user re-saves them.
  const isHttp = (u: string | null | undefined): u is string =>
    !!u && /^https?:\/\//i.test(u);
  const libraryImages = useMemo(
    () => [
      ...detail.characters
        .filter((c) => isHttp(c.imageUrl))
        .map((c) => ({
          id: `char-${c.id}`,
          name: c.name,
          kind: 'character' as const,
          imageUrl: c.imageUrl as string,
        })),
      ...detail.locations
        .filter((l) => isHttp(l.imageUrl))
        .map((l) => ({
          id: `loc-${l.id}`,
          name: l.name,
          kind: 'location' as const,
          imageUrl: l.imageUrl as string,
        })),
    ],
    [detail.characters, detail.locations],
  );

  const patchCharacter = (next: ProjectCharacter) =>
    setDetail((d) => ({
      ...d,
      characters: d.characters.map((c) => (c.id === next.id ? next : c)),
    }));

  const addCharacter = (c: ProjectCharacter) =>
    setDetail((d) => ({ ...d, characters: [...d.characters, c] }));

  const patchLocation = (next: ProjectLocation) =>
    setDetail((d) => ({
      ...d,
      locations: d.locations.map((l) => (l.id === next.id ? next : l)),
    }));

  const addLocation = (l: ProjectLocation) =>
    setDetail((d) => ({ ...d, locations: [...d.locations, l] }));

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{detail.project.title}</h1>
          <p className="text-xs text-muted-foreground">
            {detail.episodes.length} épisode{detail.episodes.length > 1 ? 's' : ''} ·
            {' '}{detail.project.sceneCount} scène{detail.project.sceneCount > 1 ? 's' : ''} ·
            {' '}{detail.characters.length} personnage{detail.characters.length > 1 ? 's' : ''} ·
            {' '}{detail.locations.length} lieu{detail.locations.length > 1 ? 'x' : ''}
          </p>
        </div>
        <StylePicker
          projectId={detail.project.id}
          initialStyle={detail.project.style}
        />
      </header>

      <Tabs defaultValue="episodes">
        <TabsList className="grid w-full grid-cols-3 sm:grid-cols-6">
          <TabsTrigger value="episodes" className="gap-1.5">
            <FilmIcon className="size-3.5" /> Épisodes
            <Badge count={detail.episodes.flatMap((e) => e.scenes).length} />
          </TabsTrigger>
          <TabsTrigger value="characters" className="gap-1.5">
            <Users className="size-3.5" /> Personnages
            <Badge count={detail.characters.length} />
          </TabsTrigger>
          <TabsTrigger value="locations" className="gap-1.5">
            <MapPin className="size-3.5" /> Lieux
            <Badge count={detail.locations.length} />
          </TabsTrigger>
          <TabsTrigger value="videos" className="gap-1.5">
            <Video className="size-3.5" /> Vidéos
            <Badge count={detail.videoCatalog.length} />
          </TabsTrigger>
          <TabsTrigger value="continue" className="gap-1.5">
            <PlusCircle className="size-3.5" /> Continuer
          </TabsTrigger>
          <TabsTrigger value="story" className="gap-1.5">
            <ScrollText className="size-3.5" /> Histoire
          </TabsTrigger>
        </TabsList>

        <TabsContent value="episodes" className="mt-4">
          <EpisodesList
            projectId={detail.project.id}
            episodes={detail.episodes}
          />
        </TabsContent>

        <TabsContent value="characters" className="mt-4">
          <CatalogPhotoPanel
            kind="character"
            projectId={detail.project.id}
            entries={detail.characters}
            libraryImages={libraryImages}
            onPatch={patchCharacter}
            onCreate={addCharacter}
          />
        </TabsContent>

        <TabsContent value="locations" className="mt-4">
          <CatalogPhotoPanel
            kind="location"
            projectId={detail.project.id}
            entries={detail.locations}
            libraryImages={libraryImages}
            onPatch={patchLocation}
            onCreate={addLocation}
          />
        </TabsContent>

        <TabsContent value="videos" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Catalogue vidéo</CardTitle>
              <p className="text-xs text-muted-foreground">
                Tous les clips générés pour ce projet, du plus récent au plus
                ancien. Ouvre la scène pour en faire la version active ou
                re-animer.
              </p>
            </CardHeader>
            <CardContent>
              <ProjectVideoCatalogPanel
                projectId={detail.project.id}
                entries={detail.videoCatalog}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="continue" className="mt-4">
          <ContinueStoryPanel
            project={detail.project}
            episodes={detail.episodes}
            characters={detail.characters}
            locations={detail.locations}
          />
        </TabsContent>

        <TabsContent value="story" className="mt-4">
          <StoryEditor
            project={detail.project}
            onSaved={(p) =>
              setDetail((d) => ({ ...d, project: { ...d.project, ...p } }))
            }
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Badge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span className="ml-0.5 rounded bg-muted px-1 text-[10px] tabular-nums">
      {count}
    </span>
  );
}

function StoryEditor({
  project,
  onSaved,
}: {
  project: ProjectDetail['project'];
  onSaved: (p: Partial<ProjectDetail['project']>) => void;
}) {
  const [title, setTitle] = useState(project.title);
  const [story, setStory] = useState(project.story);
  const [isPending, startTransition] = useTransition();

  const save = () => {
    startTransition(async () => {
      const res = await updateProjectAction({
        id: project.id,
        title,
        story,
      });
      if (res?.data?.id) {
        onSaved({ title, story });
        toast.success('Projet mis à jour');
      } else if (res?.serverError) {
        toast.error(res.serverError);
      }
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Histoire source</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1.5">
          <label className="text-sm font-medium">Titre</label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium">Histoire</label>
          <Textarea
            value={story}
            onChange={(e) => setStory(e.target.value)}
            rows={12}
            placeholder="L'histoire brute à partir de laquelle tu as généré les scènes."
          />
          <p className="text-[11px] text-muted-foreground">
            Modifier l'histoire ne re-décompose pas les scènes automatiquement —
            c'est volontaire pour ne pas écraser ton travail.
          </p>
        </div>
        <div className="flex justify-end gap-2">
          <Link href="/projects">
            <Button variant="ghost" size="sm" type="button">
              Retour
            </Button>
          </Link>
          <Button size="sm" onClick={save} disabled={isPending}>
            Enregistrer
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
