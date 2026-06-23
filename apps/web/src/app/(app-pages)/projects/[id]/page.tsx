import { Button } from '@/components/ui/button';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { ProjectHubFetcher } from './ProjectHubFetcher';
import { Spinner } from '@/components/ui/spinner';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ProjectPage({ params }: PageProps) {
  const { id } = await params;

  return (
    <div className="mx-auto max-w-6xl p-6">
      <div className="mb-4">
        <Link href="/projects">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="mr-1 size-4" /> Mes projets
          </Button>
        </Link>
      </div>
      <Suspense fallback={
        <div className="flex h-64 w-full flex-col items-center justify-center text-muted-foreground">
          <Spinner className="mb-2 size-6" />
          <span className="text-sm">Chargement du hub...</span>
        </div>
      }>
        <ProjectHubFetcher id={id} />
      </Suspense>
    </div>
  );
}
