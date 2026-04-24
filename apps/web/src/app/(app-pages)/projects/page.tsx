import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { listProjects } from '@/data/user/projects';
import { FilmIcon, ImageIcon, MapPin, Plus, Users } from 'lucide-react';
import Link from 'next/link';

/**
 * Projects list — main entry after login.
 * Shows user's mini-series with shot/character/location counts.
 */
export default async function ProjectsPage() {
  const projects = await listProjects();

  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Mes projets</h1>
          <p className="text-sm text-muted-foreground">
            Chaque projet = une mini-série. Une histoire, décomposée en scènes.
          </p>
        </div>
        <Link href="/projects/new">
          <Button>
            <Plus className="mr-1 size-4" /> Nouveau projet
          </Button>
        </Link>
      </header>

      {projects.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
            <FilmIcon className="size-10 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              Aucun projet. Commence par écrire ton histoire.
            </p>
            <Link href="/projects/new">
              <Button>
                <Plus className="mr-1 size-4" /> Créer un projet
              </Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {projects.map((p) => (
            <Link key={p.id} href={`/projects/${p.id}`} className="group">
              <Card className="h-full transition hover:border-primary/60 hover:shadow-md">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <FilmIcon className="size-4 text-primary shrink-0" />
                    <span className="truncate">{p.title}</span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="mb-3 line-clamp-2 text-xs text-muted-foreground">
                    {p.story || 'Aucune histoire définie.'}
                  </p>
                  <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <ImageIcon className="size-3" /> {p.sceneCount} scène{p.sceneCount > 1 ? 's' : ''}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="size-3" /> {p.characterCount}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="size-3" /> {p.locationCount}
                    </span>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
