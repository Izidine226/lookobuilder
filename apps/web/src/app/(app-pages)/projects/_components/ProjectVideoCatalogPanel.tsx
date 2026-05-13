'use client';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { deleteSceneVideoGenerationAction } from '@/data/user/scenes';
import { Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import type { ProjectVideoCatalogEntry } from '../_domain/types';

export function ProjectVideoCatalogPanel({
  projectId,
  entries,
}: {
  projectId: string;
  entries: ProjectVideoCatalogEntry[];
}) {
  const router = useRouter();
  const [deleting, setDeleting] = useState<string | null>(null);

  if (entries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Aucune vidéo en catalogue pour ce projet. Lance une animation depuis
        l&apos;éditeur de scène — chaque rendu prêt est ajouté ici
        automatiquement.
      </p>
    );
  }

  const remove = async (id: string) => {
    setDeleting(id);
    try {
      const res = await deleteSceneVideoGenerationAction({
        generationId: id,
        projectId,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      toast.success('Clip retiré du catalogue');
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Échec');
    } finally {
      setDeleting(null);
    }
  };

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {entries.map((e) => (
        <div
          key={e.id}
          className="overflow-hidden rounded-lg border bg-card text-card-foreground"
        >
          <video
            src={e.videoUrl}
            controls
            playsInline
            className="aspect-[9/16] w-full bg-black object-contain"
          />
          <div className="space-y-2 p-3 text-xs">
            <p className="font-medium leading-tight">{e.sceneTitle}</p>
            <p className="text-muted-foreground">
              {new Date(e.createdAt).toLocaleString('fr-FR')}
              {e.provider ? ` · ${e.provider}` : ''}
              {e.durationSeconds != null ? ` · ${e.durationSeconds}s` : ''}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" className="h-8" asChild>
                <Link href={`/projects/${projectId}/scenes/${e.sceneId}`}>
                  Ouvrir la scène
                </Link>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-destructive hover:text-destructive"
                onClick={() => remove(e.id)}
                disabled={deleting === e.id}
                title="Retirer du catalogue"
              >
                {deleting === e.id ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <Trash2 className="size-3.5" />
                )}
              </Button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
