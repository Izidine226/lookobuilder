import { getProjectAssets } from '@/data/user/scenes';
import { ProjectContextProvider } from './_components/ProjectContext';
import { notFound } from 'next/navigation';

export default async function ScenesLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const assets = await getProjectAssets(id);
  
  if (!assets) {
    notFound();
  }

  return (
    <ProjectContextProvider assets={assets}>
      {children}
    </ProjectContextProvider>
  );
}
