import { getSceneEditView } from '@/data/user/scenes';
import { notFound, redirect } from 'next/navigation';
import { SimpleSceneEditor } from '../../../_components/SimpleSceneEditor';

interface PageProps {
  params: Promise<{ id: string; sceneId: string }>;
}

/**
 * Scene editor — scene-as-unit. Loads action + dialogue + project style
 * and hands them to the SimpleSceneEditor (no shot decomposition layer).
 */
export default async function SceneEditorPage({ params }: PageProps) {
  const { id: projectId, sceneId } = await params;
  const view = await getSceneEditView(sceneId);
  if (!view) notFound();

  if (view.projectId !== projectId) {
    redirect(`/projects/${view.projectId}/scenes/${sceneId}`);
  }

  return <SimpleSceneEditor view={view} />;
}
