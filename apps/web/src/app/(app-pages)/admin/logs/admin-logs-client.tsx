'use client';

/**
 * Live tail viewer.
 *
 *   - Polls /api/admin/logs every 3s.
 *   - Filters by level, source, scene_id, user_id (URL query params kept
 *     in sync so you can share / bookmark a view).
 *   - Click a row to expand metadata (jsonb pretty-printed).
 *   - Pause button when you're inspecting a row and want the list to
 *     stop reshuffling.
 *
 * The viewer is "tail -f for app_logs" — keep it dense and dumb.
 */

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type LogRow = {
  id: string;
  created_at: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  source: string;
  event: string;
  user_id: string | null;
  scene_id: string | null;
  shot_id: string | null;
  series_id: string | null;
  provider: string | null;
  model: string | null;
  duration_ms: number | null;
  status: string | null;
  error_message: string | null;
  inngest_run_id: string | null;
  trace_id: string | null;
  metadata: Record<string, unknown> | null;
};

const LEVEL_BADGE: Record<LogRow['level'], string> = {
  debug: 'bg-zinc-500/15 text-zinc-500',
  info: 'bg-sky-500/15 text-sky-500',
  warn: 'bg-amber-500/15 text-amber-500',
  error: 'bg-rose-500/15 text-rose-500',
};

const SOURCE_BADGE: Record<string, string> = {
  action: 'bg-violet-500/15 text-violet-400',
  inngest: 'bg-emerald-500/15 text-emerald-400',
  provider: 'bg-orange-500/15 text-orange-400',
  gateway: 'bg-cyan-500/15 text-cyan-400',
  webhook: 'bg-pink-500/15 text-pink-400',
  credit: 'bg-yellow-500/15 text-yellow-400',
  cron: 'bg-blue-500/15 text-blue-400',
};

function relativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 1000) return 'à l\'instant';
  if (ms < 60_000) return `${Math.floor(ms / 1000)}s`;
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m`;
  return new Intl.DateTimeFormat('fr-FR', { timeStyle: 'short' }).format(new Date(iso));
}

function formatDuration(ms: number | null): string {
  if (ms === null || ms === undefined) return '';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function AdminLogsClient() {
  const [rows, setRows] = useState<LogRow[]>([]);
  const [paused, setPaused] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [level, setLevel] = useState<string>('');
  const [source, setSource] = useState<string>('');
  const [userId, setUserId] = useState<string>('');
  const [sceneId, setSceneId] = useState<string>('');
  const [traceId, setTraceId] = useState<string>('');

  // Track scrollback so we don't re-fetch the whole history every 3s —
  // only the rows newer than the most recent we have.
  const latestTsRef = useRef<string | null>(null);

  const fetchLogs = useCallback(
    async (initial: boolean) => {
      const params = new URLSearchParams();
      if (level) params.set('level', level);
      if (source) params.set('source', source);
      if (userId) params.set('user_id', userId);
      if (sceneId) params.set('scene_id', sceneId);
      if (traceId) params.set('trace_id', traceId);
      if (!initial && latestTsRef.current) {
        params.set('since', latestTsRef.current);
      }
      params.set('limit', initial ? '200' : '100');
      try {
        const res = await fetch(`/api/admin/logs?${params.toString()}`);
        if (!res.ok) {
          setError(`HTTP ${res.status}`);
          return;
        }
        setError(null);
        const data = (await res.json()) as { rows: LogRow[] };
        if (initial) {
          setRows(data.rows);
        } else if (data.rows.length > 0) {
          setRows((prev) => {
            const knownIds = new Set(prev.map((r) => r.id));
            const fresh = data.rows.filter((r) => !knownIds.has(r.id));
            return [...fresh, ...prev].slice(0, 500);
          });
        }
        if (data.rows.length > 0) {
          latestTsRef.current = data.rows[0].created_at;
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'fetch failed');
      }
    },
    [level, source, userId, sceneId, traceId],
  );

  // Refetch the WHOLE list when filters change.
  useEffect(() => {
    latestTsRef.current = null;
    void fetchLogs(true);
  }, [fetchLogs]);

  // Live tail.
  useEffect(() => {
    if (paused) return;
    const interval = setInterval(() => {
      void fetchLogs(false);
    }, 3000);
    return () => clearInterval(interval);
  }, [paused, fetchLogs]);

  const counts = useMemo(() => {
    const acc: Record<string, number> = { info: 0, warn: 0, error: 0 };
    for (const r of rows) acc[r.level] = (acc[r.level] ?? 0) + 1;
    return acc;
  }, [rows]);

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-6">
      <header className="flex items-baseline justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Admin · Logs</h1>
          <p className="text-sm text-muted-foreground">
            Tail temps réel des évènements applicatifs. Filtre par level / source / scène.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="text-sky-500">{counts.info ?? 0} info</span>
          <span className="text-amber-500">{counts.warn ?? 0} warn</span>
          <span className="text-rose-500">{counts.error ?? 0} error</span>
          <Button
            variant={paused ? 'default' : 'outline'}
            size="sm"
            onClick={() => setPaused((v) => !v)}
          >
            {paused ? '▶ Reprendre' : '⏸ Pause'}
          </Button>
        </div>
      </header>

      {/* Filters */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <select
          value={level}
          onChange={(e) => setLevel(e.target.value)}
          className="h-9 rounded-md border bg-background px-2 text-sm"
        >
          <option value="">Tous les levels</option>
          <option value="info">info</option>
          <option value="warn">warn</option>
          <option value="error">error</option>
          <option value="debug">debug</option>
        </select>
        <select
          value={source}
          onChange={(e) => setSource(e.target.value)}
          className="h-9 rounded-md border bg-background px-2 text-sm"
        >
          <option value="">Toutes les sources</option>
          <option value="action">action</option>
          <option value="inngest">inngest</option>
          <option value="provider">provider</option>
          <option value="gateway">gateway</option>
          <option value="webhook">webhook</option>
          <option value="credit">credit</option>
          <option value="cron">cron</option>
        </select>
        <Input
          placeholder="user_id (uuid)"
          value={userId}
          onChange={(e) => setUserId(e.target.value.trim())}
        />
        <Input
          placeholder="scene_id (uuid)"
          value={sceneId}
          onChange={(e) => setSceneId(e.target.value.trim())}
        />
        <Input
          placeholder="trace_id"
          value={traceId}
          onChange={(e) => setTraceId(e.target.value.trim())}
        />
      </div>

      {error && (
        <div className="rounded-md border border-rose-500/40 bg-rose-500/10 p-2 text-sm text-rose-500">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border">
        <div className="max-h-[70vh] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-muted/80 text-left text-xs uppercase tracking-wide text-muted-foreground backdrop-blur">
              <tr>
                <th className="px-3 py-2 font-medium">Quand</th>
                <th className="px-3 py-2 font-medium">Source</th>
                <th className="px-3 py-2 font-medium">Évènement</th>
                <th className="px-3 py-2 font-medium">Cible</th>
                <th className="px-3 py-2 font-medium">Durée</th>
                <th className="px-3 py-2 font-medium">Détail</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
                    Aucun log pour ces filtres.
                  </td>
                </tr>
              )}
              {rows.map((r) => {
                const expanded = expandedId === r.id;
                return (
                  <Fragment key={r.id}>
                    <tr
                      className="cursor-pointer border-t hover:bg-muted/30"
                      onClick={() => setExpandedId(expanded ? null : r.id)}
                    >
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-muted-foreground">
                        {relativeTime(r.created_at)}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-xs ${SOURCE_BADGE[r.source] ?? 'bg-zinc-500/15 text-zinc-400'}`}
                        >
                          {r.source}
                        </span>
                        <span
                          className={`ml-1 rounded px-1.5 py-0.5 text-xs ${LEVEL_BADGE[r.level]}`}
                        >
                          {r.level}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {r.event}
                        {r.error_message && (
                          <span className="ml-2 text-xs text-rose-400">
                            — {r.error_message}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                        {r.scene_id ? `scene=${r.scene_id.slice(0, 8)}` : ''}
                        {r.shot_id ? ` shot=${r.shot_id.slice(0, 8)}` : ''}
                        {r.user_id ? ` user=${r.user_id.slice(0, 8)}` : ''}
                        {r.trace_id && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTraceId(r.trace_id ?? '');
                            }}
                            className="ml-1 rounded bg-emerald-500/15 px-1 text-[10px] text-emerald-400 hover:bg-emerald-500/30"
                            title="Cliquer pour filtrer sur cette trace"
                          >
                            {r.trace_id}
                          </button>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs tabular-nums text-muted-foreground">
                        {formatDuration(r.duration_ms)}
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">
                        {r.provider && `${r.provider}${r.model ? ` · ${r.model}` : ''}`}
                        {r.status && (
                          <span className="ml-2 italic">[{r.status}]</span>
                        )}
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="border-t bg-muted/10">
                        <td colSpan={6} className="px-3 py-3">
                          <pre className="overflow-x-auto rounded bg-background p-3 font-mono text-xs">
                            {JSON.stringify(
                              {
                                id: r.id,
                                created_at: r.created_at,
                                inngest_run_id: r.inngest_run_id,
                                user_id: r.user_id,
                                scene_id: r.scene_id,
                                shot_id: r.shot_id,
                                series_id: r.series_id,
                                metadata: r.metadata,
                              },
                              null,
                              2,
                            )}
                          </pre>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
