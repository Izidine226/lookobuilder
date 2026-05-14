-- Migration: track LLM usage and costs (Inngest workers + LiteLLM gateway).
-- One row per provider call, attributable to a user and optionally a scene/shot/series.

create table if not exists public.llm_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  series_id uuid references public.series (id) on delete set null,
  scene_id uuid references public.scenes (id) on delete set null,
  shot_id uuid references public.shots (id) on delete set null,

  provider text not null,         -- 'gemini', 'kling', 'grok', ...
  model text not null,            -- 'gemini-3-pro-image-preview', 'kling-v3', ...
  operation text not null,        -- 'image_gen', 'video_gen', 'text_gen', 'describe'

  cost_usd numeric(10, 6),
  tokens_input integer,
  tokens_output integer,
  duration_seconds numeric(10, 3), -- video output length, not wall-clock

  inngest_run_id text,
  inngest_event_id text,
  litellm_request_id text,
  status text not null default 'success', -- 'success' | 'error'
  error_message text,
  metadata jsonb not null default '{}'::jsonb,

  created_at timestamptz not null default now()
);

create index if not exists llm_usage_user_created_idx
  on public.llm_usage (user_id, created_at desc);
create index if not exists llm_usage_scene_idx
  on public.llm_usage (scene_id) where scene_id is not null;
create index if not exists llm_usage_shot_idx
  on public.llm_usage (shot_id) where shot_id is not null;
create index if not exists llm_usage_series_idx
  on public.llm_usage (series_id) where series_id is not null;

alter table public.llm_usage enable row level security;

create policy "users read own llm_usage"
  on public.llm_usage
  for select
  using (user_id = auth.uid());

-- Inserts come from server-side workers (service role) only.
-- No insert/update/delete policy for end-users on purpose.
