import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FilmIcon, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function Loading() {
  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Mes projets</h1>
          <p className="text-sm text-muted-foreground">
            Chaque projet = une mini-série. Une histoire, décomposée en scènes.
          </p>
        </div>
        <Button disabled>
          <Plus className="mr-1 size-4" /> Nouveau projet
        </Button>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Card key={i} className="h-full">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <FilmIcon className="size-4 text-primary shrink-0 opacity-50" />
                <Skeleton className="h-5 w-3/4" />
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Skeleton className="mb-3 h-8 w-full" />
              <div className="flex items-center gap-3">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-4 w-12" />
                <Skeleton className="h-4 w-12" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
