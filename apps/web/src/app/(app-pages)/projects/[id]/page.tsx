import { Button } from '@/components/ui/button';
import { getProject } from '@/data/user/projects';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ProjectHub } from '../_components/ProjectHub';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ProjectPage({ params }: PageProps) {
  const { id } = await params;
  const detail = await getProject(id);
  if (!detail) notFound();

  return (
    <div className="mx-auto max-w-6xl p-6">
      <div className="mb-4">
        <Link href="/projects">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="mr-1 size-4" /> Mes projets
          </Button>
        </Link>
      </div>
      <ProjectHub initialDetail={detail} />
    </div>
  );
}
