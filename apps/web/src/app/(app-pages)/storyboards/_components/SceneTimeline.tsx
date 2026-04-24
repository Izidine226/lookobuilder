'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ImageOff } from 'lucide-react';
import Image from 'next/image';
import type { Shot } from '../_domain/types';

interface SceneTimelineProps {
  shots: Shot[];
  onMove: (fromIndex: number, toIndex: number) => void;
  /**
   * - "grid": responsive grid (default, for a full-page preview section)
   * - "strip": horizontal scroll row (for a dashboard bottom dock)
   */
  variant?: 'grid' | 'strip';
}

/**
 * Read-only final render: for each shot, the selected variant + dialogue below.
 * Users reorder shots here to finalize narrative flow.
 */
export function SceneTimeline({ shots, onMove, variant = 'grid' }: SceneTimelineProps) {
  if (shots.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Ajoutez des shots et générez des variantes pour voir l&apos;aperçu de la scène.
      </p>
    );
  }

  const isStrip = variant === 'strip';

  return (
    <div
      className={cn(
        isStrip
          ? 'flex gap-3 overflow-x-auto pb-2'
          : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3',
      )}
    >
      {shots.map((shot, index) => {
        const selected = shot.variants.find((v) => v.id === shot.selectedVariantId);
        const UpIcon = isStrip ? ArrowLeft : ArrowUp;
        const DownIcon = isStrip ? ArrowRight : ArrowDown;
        return (
          <Card
            key={shot.id}
            className={cn('overflow-hidden', isStrip && 'w-40 shrink-0')}
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0 p-2 pb-1">
              <CardTitle className="text-xs">Shot {shot.order}</CardTitle>
              <div className="flex gap-0.5">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-6"
                  onClick={() => onMove(index, index - 1)}
                  disabled={index === 0}
                  aria-label="Déplacer avant"
                >
                  <UpIcon className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-6"
                  onClick={() => onMove(index, index + 1)}
                  disabled={index === shots.length - 1}
                  aria-label="Déplacer après"
                >
                  <DownIcon className="size-3.5" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className={cn('space-y-1.5', isStrip ? 'p-2 pt-0' : 'pb-4')}>
              <div
                className={cn(
                  'relative overflow-hidden rounded-md bg-muted',
                  isStrip ? 'aspect-[9/16]' : 'aspect-[4/5]',
                )}
              >
                {selected ? (
                  <Image
                    src={selected.imageUrl}
                    alt={`Shot ${shot.order}`}
                    fill
                    sizes={isStrip ? '160px' : '(max-width: 768px) 100vw, 33vw'}
                    className="object-cover"
                    unoptimized
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-muted-foreground">
                    <ImageOff className={isStrip ? 'size-5' : 'size-8'} />
                  </div>
                )}
              </div>
              <p
                className={cn(
                  isStrip ? 'line-clamp-2 text-xs' : 'min-h-10 text-sm',
                )}
              >
                {shot.dialogue || (
                  <span className="text-muted-foreground italic">
                    (pas de texte)
                  </span>
                )}
              </p>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
