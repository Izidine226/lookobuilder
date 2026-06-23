import { getSceneDetails } from '@/data/user/scenes';
import { notFound, redirect } from 'next/navigation';
import { SceneEditorWrapper } from '../_components/SceneEditorWrapper';

interface PageProps {
  params: Promise<{ id: string; sceneId: string }>;
}

/**
 * Scene editor — scene-as-unit. Loads action + dialogue + project style
 * and hands them to the SimpleSceneEditor (no shot decomposition layer).
 */
export default async function SceneEditorPage({ params }: PageProps) {
  const { id: projectId, sceneId } = await params;
  const sceneDetails = await getSceneDetails(sceneId);
  
  if (!sceneDetails) {
    notFound();
  }

  if (sceneDetails.projectId !== projectId) {
    redirect(`/projects/${sceneDetails.projectId}/scenes/${sceneId}`);
  }

  return <SceneEditorWrapper sceneDetails={sceneDetails} />;
}
