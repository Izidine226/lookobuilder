'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { FilmIcon, Pencil } from 'lucide-react';
import Link from 'next/link';
import type { ProjectScene } from '../_domain/types';

/**
 * Compact list of scenes with a link to each scene editor.
 * Shot counts help the user see where they left off.
 */
export function ScenesList({
  projectId,
  scenes,
}: {
  projectId: string;
  scenes: ProjectScene[];
}) {
  if (scenes.length === 0) {
    return (
      <Card className="border-dashed">
        <CardContent className="flex flex-col items-center gap-2 p-8 text-center">
          <FilmIcon className="size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            Aucune scène — retourne dans "Histoire" et re-décompose si besoin.
          </p>
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="space-y-2">
      {scenes.map((s) => (
        <Card key={s.id} className="transition hover:border-primary/40">
          <CardContent className="flex items-start justify-between gap-3 p-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                  Scène {s.order}
                </span>
                <h3 className="truncate text-sm font-medium">{s.title}</h3>
              </div>
              <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                {s.script || 'Aucun script.'}
              </p>
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                {s.shotCount} prise{s.shotCount > 1 ? 's' : ''}
              </p>
            </div>
            <Link href={`/projects/${projectId}/scenes/${s.id}`}>
              <Button size="sm" variant="outline">
                <Pencil className="mr-1 size-3.5" /> Ouvrir
              </Button>
            </Link>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
