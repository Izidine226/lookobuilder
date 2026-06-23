import { getProject } from '@/data/user/projects';
import { notFound } from 'next/navigation';
import { ProjectHub } from '../_components/ProjectHub';

export async function ProjectHubFetcher({ id }: { id: string }) {
  const detail = await getProject(id);
  if (!detail) notFound();

  return <ProjectHub initialDetail={detail} />;
}
