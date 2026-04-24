import { NewProjectForm } from '../_components/NewProjectForm';

/**
 * Step 1 — create a project from a story.
 * The form handles: title input, story textarea, AI decomposition preview,
 * and final persistence via createProjectAction.
 */
export default function NewProjectPage() {
  return (
    <div className="mx-auto max-w-3xl p-6">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold">Nouveau projet</h1>
        <p className="text-sm text-muted-foreground">
          Écris ton histoire — l'IA la découpera en scènes, personnages et
          lieux que tu pourras ensuite compléter avec des photos.
        </p>
      </header>
      <NewProjectForm />
    </div>
  );
}
