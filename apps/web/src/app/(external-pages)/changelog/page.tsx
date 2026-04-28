import { ChangelogMarkdown } from '@/components/changelog-markdown';
import { Badge } from '@/components/ui/badge';
import { T } from '@/components/ui/Typography';
import { APP_VERSION } from '@/lib/app-version';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Nouveautés — Looko',
  description: `Journal des versions et changements de Looko (v${APP_VERSION}).`,
};

export default async function ChangelogPage() {
  const changelogPath = path.join(process.cwd(), 'CHANGELOG.md');
  const markdown = await readFile(changelogPath, 'utf8');

  return (
    <div className="container mx-auto max-w-3xl px-4 py-12 md:py-16">
      <div className="mb-8 space-y-3">
        <Badge variant="outline" className="font-mono text-xs">
          v{APP_VERSION}
        </Badge>
        <T.H1 className="text-4xl font-semibold tracking-tight">Nouveautés</T.H1>
        <T.P className="text-muted-foreground">
          Historique des versions déployées. Mis à jour automatiquement à chaque
          release.
        </T.P>
      </div>
      <ChangelogMarkdown source={markdown} />
    </div>
  );
}
