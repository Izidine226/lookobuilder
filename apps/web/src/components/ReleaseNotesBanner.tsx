'use client';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { APP_VERSION } from '@/lib/app-version';
import { semverGt } from '@/lib/compare-semver';
import { Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

const STORAGE_KEY = 'looko_last_seen_app_version';

function shouldShowBanner(lastSeen: string | null): boolean {
  if (lastSeen === null) {
    return true;
  }
  try {
    return semverGt(APP_VERSION, lastSeen);
  } catch {
    return true;
  }
}

export function ReleaseNotesBanner() {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
    const lastSeen = localStorage.getItem(STORAGE_KEY);
    setOpen(shouldShowBanner(lastSeen));
  }, []);

  function dismiss() {
    localStorage.setItem(STORAGE_KEY, APP_VERSION);
    setOpen(false);
  }

  if (!mounted || !open) {
    return null;
  }

  return (
    <div className="border-b bg-muted/40 px-4 py-3">
      <Alert className="mx-auto max-w-[1440px] border-primary/30 bg-background/80">
        <Sparkles className="size-4" />
        <AlertTitle>Nouvelle version disponible ({APP_VERSION})</AlertTitle>
        <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span>
            Consultez les dernières améliorations et correctifs dans le journal
            des versions.
          </span>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" asChild>
              <Link href="/changelog">Voir les nouveautés</Link>
            </Button>
            <Button size="sm" variant="ghost" type="button" onClick={dismiss}>
              Fermer
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    </div>
  );
}
