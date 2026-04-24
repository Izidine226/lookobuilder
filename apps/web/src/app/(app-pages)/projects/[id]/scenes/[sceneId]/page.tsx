import { getSceneForEdit } from '@/data/user/storyboards';
import { notFound, redirect } from 'next/navigation';
import { SceneEditorClient } from '../../../_components/SceneEditorClient';

interface PageProps {
  params: Promise<{ id: string; sceneId: string }>;
}

/**
 * Scene editor — reuses the existing SceneBuilder hydrated with the scene
 * loaded from Supabase. Save goes to the project-scoped action.
 */
export default async function SceneEditorPage({ params }: PageProps) {
  const { id: projectId, sceneId } = await params;
  const loaded = await getSceneForEdit(sceneId);
  if (!loaded) notFound();

  // Defensive: if the URL project doesn't match the scene's actual project,
  // redirect to the correct one.
  if (loaded.projectId !== projectId) {
    redirect(`/projects/${loaded.projectId}/scenes/${sceneId}`);
  }

  return (
    <SceneEditorClient projectId={projectId} initialSceneState={loaded.scene} />
  );
}
