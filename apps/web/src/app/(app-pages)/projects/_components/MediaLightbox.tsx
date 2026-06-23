'use client';

import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';
import Image from 'next/image';
import { Download, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ReactNode } from 'react';

interface MediaLightboxProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  url: string | null;
  title?: string;
  isVideo?: boolean;
  /** Custom actions rendered below the image (e.g., "Select this variant") */
  actions?: ReactNode;
  onDownload?: () => void;
}

export function MediaLightbox({
  open,
  onOpenChange,
  url,
  title,
  isVideo = false,
  actions,
  onDownload,
}: MediaLightboxProps) {
  if (!url) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent 
        className="max-w-[95vw] md:max-w-[80vw] h-[95vh] md:h-[90vh] bg-black/90 border-white/10 p-0 flex flex-col overflow-hidden backdrop-blur-xl"
        // Prevent clicking inside from closing unnecessarily if not clicking overlay
      >
        <div className="absolute top-4 right-4 z-50 flex items-center gap-2">
          {onDownload && (
            <Button
              variant="outline"
              size="icon"
              className="rounded-full bg-black/50 border-white/20 text-white hover:bg-primary/20 hover:text-primary transition-all backdrop-blur-md"
              onClick={onDownload}
              title="Télécharger"
            >
              <Download className="size-4" />
            </Button>
          )}
          <Button
            variant="outline"
            size="icon"
            className="rounded-full bg-black/50 border-white/20 text-white hover:bg-destructive/20 hover:text-destructive transition-all backdrop-blur-md"
            onClick={() => onOpenChange(false)}
            title="Fermer"
          >
            <X className="size-4" />
          </Button>
        </div>

        {title && (
          <div className="absolute top-4 left-4 z-50">
            <DialogTitle className="text-white/90 bg-black/50 px-3 py-1.5 rounded-full border border-white/10 backdrop-blur-md text-sm font-medium">
              {title}
            </DialogTitle>
          </div>
        )}

        <div className="relative flex-1 flex flex-col items-center justify-center p-4 md:p-8">
          <div className={cn(
            "relative w-full h-full flex items-center justify-center overflow-hidden rounded-lg",
            // If we have actions, leave a bit of room at the bottom
            actions ? "pb-16" : ""
          )}>
            {isVideo ? (
              <video
                src={url}
                className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
                controls
                autoPlay
                loop
                playsInline
              />
            ) : (
              <Image
                src={url}
                alt={title || "Media"}
                fill
                sizes="100vw"
                className="object-contain"
                unoptimized
              />
            )}
          </div>

          {actions && (
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 bg-black/60 px-4 py-3 rounded-full border border-white/10 backdrop-blur-md shadow-2xl">
              {actions}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
