-- Migration: structured event log for runtime observability.
--
-- Every meaningful step of a user-triggered operation writes a row here.
-- The goal is to answer "what happened" in seconds, not to reconstruct
-- the world from console.log greps.
--
-- Cardinality: one row per "interesting event" (action entry, provider
-- call exit, Inngest step, credit operation). Expect ~5-20 rows per
-- user-action chain. Keep ~30 days; older rows can be archived to S3
-- if you ever care.

create table if not exists public.app_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),

  level text not null check (level in ('debug', 'info', 'warn', 'error')),
  source text not null,          -- 'action' | 'inngest' | 'provider' | 'gateway' | 'webhook' | 'credit'
  event text not null,           -- 'scene.image.requested' | 'kling.animate.start' | …

  -- Scoping ids. All nullable — a row may have just user_id, or none
  -- at all (e.g. cron logs).
  user_id uuid references auth.users (id) on delete set null,
  series_id uuid,
  scene_id uuid,
  shot_id uuid,

  -- Provider context (when applicable).
  provider text,                 -- 'gemini' | 'kling' | 'grok' | 'litellm'
  model text,                    -- 'gemini-3-pro-image-preview', …

  -- Execution context.
  duration_ms integer,           -- wall-clock of the wrapped op
  status text,                   -- 'started' | 'ok' | 'error' | 'timeout'
  error_message text,            -- short, free-text. Stack lives in metadata.

  -- Inngest linkage (so we can join across run id).
  inngest_run_id text,
  inngest_event_id text,

  -- Anything else: payload sizes, attempt #, custom counters.
  metadata jsonb not null default '{}'::jsonb
);

-- Indexes optimised for the admin viewer.
create index if not exists app_logs_created_idx
  on public.app_logs (created_at desc);
create index if not exists app_logs_user_created_idx
  on public.app_logs (user_id, created_at desc) where user_id is not null;
create index if not exists app_logs_scene_idx
  on public.app_logs (scene_id, created_at desc) where scene_id is not null;
create index if not exists app_logs_shot_idx
  on public.app_logs (shot_id, created_at desc) where shot_id is not null;
create index if not exists app_logs_level_idx
  on public.app_logs (level, created_at desc) where level in ('warn', 'error');
create index if not exists app_logs_inngest_run_idx
  on public.app_logs (inngest_run_id) where inngest_run_id is not null;

alter table public.app_logs enable row level security;

-- Read-only for the owning user (own logs).
create policy "users read own app_logs"
  on public.app_logs
  for select
  using (user_id = auth.uid());

-- Admin write happens via service role; no insert policy for end-users.
