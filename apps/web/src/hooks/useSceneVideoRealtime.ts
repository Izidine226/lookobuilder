'use client';

/**
 * Subscribe to a scene's video_* columns via Supabase Realtime.
 *
 * The Inngest worker (`generate-scene-video`) writes status transitions
 * (queued → processing → ready/error) to the row. This hook turns those
 * UPDATEs into immediate UI state without polling.
 *
 * Usage:
 *   useSceneVideoRealtime(sceneId, (row) => {
 *     setVideo({ status: row.video_status, url: row.video_url, ... });
 *   });
 *
 * SOLID: a thin adapter on top of supabase-js. The caller owns the
 * reducer; the hook only routes events.
 */

import { useEffect } from 'react';
import { createClient } from '@/supabase-clients/client';

export type SceneVideoRow = {
  id: string;
  video_status: 'idle' | 'queued' | 'processing' | 'ready' | 'error';
  video_provider: string | null;
  video_job_id: string | null;
  video_url: string | null;
  video_error: string | null;
  video_duration_seconds: number | null;
};

export function useSceneVideoRealtime(
  sceneId: string | null | undefined,
  onChange: (row: SceneVideoRow) => void,
): void {
  useEffect(() => {
    if (!sceneId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`scene-video:${sceneId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'scenes',
          filter: `id=eq.${sceneId}`,
        },
        (payload) => {
          const row = payload.new as Partial<SceneVideoRow>;
          if (
            'video_status' in row ||
            'video_url' in row ||
            'video_error' in row
          ) {
            onChange(row as SceneVideoRow);
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [sceneId, onChange]);
}

/** Same hook, scoped to a `shots` row. */
export function useShotVideoRealtime(
  shotId: string | null | undefined,
  onChange: (row: SceneVideoRow) => void,
): void {
  useEffect(() => {
    if (!shotId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`shot-video:${shotId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'shots',
          filter: `id=eq.${shotId}`,
        },
        (payload) => {
          const row = payload.new as Partial<SceneVideoRow>;
          if (
            'video_status' in row ||
            'video_url' in row ||
            'video_error' in row
          ) {
            onChange(row as SceneVideoRow);
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [shotId, onChange]);
}
