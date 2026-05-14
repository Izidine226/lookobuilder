-- Migration: credit ledger.
--
-- One immutable row per credit-affecting event. The user's balance is the
-- SUM of `amount_credits` for that user. We never UPDATE rows after insert
-- — refunds and commits are NEW rows that reference the original `hold`.
--
-- Sources of truth:
--   - kind='grant'   : free tier reset, manual top-up, Stripe purchase
--   - kind='hold'    : pre-debit before firing an Inngest worker (negative)
--   - kind='commit'  : converts a hold to final debit (zero amount, marks
--                      the hold as settled). Kept as a separate row for audit.
--   - kind='refund'  : reverses a hold or debit (positive)
--   - kind='debit'   : LiteLLM webhook one-shot debit (no prior hold, e.g.
--                      sync user-blocking calls)

do $$
begin
  if not exists (select 1 from pg_type where typname = 'credit_transaction_kind') then
    create type public.credit_transaction_kind as enum (
      'grant',
      'hold',
      'commit',
      'refund',
      'debit'
    );
  end if;
end $$;

create table if not exists public.credit_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind public.credit_transaction_kind not null,

  -- Positive for grants/refunds, negative for holds/debits, zero for commit.
  amount_credits numeric(12, 4) not null,

  -- Provider-side cost in USD that produced this credit movement (audit).
  -- Null for pure grants / refunds without underlying spend.
  provider_cost_usd numeric(12, 6),

  -- Markup applied at the time of the transaction. Captures pricing at
  -- decision time so retroactive matrix changes don't rewrite history.
  markup_applied numeric(5, 3),

  -- Reference to the related entity (scene, shot, llm_usage row, …).
  ref_kind text,
  ref_id uuid,

  -- For 'commit' / 'refund' rows: the hold tx they settle.
  parent_tx_id uuid references public.credit_transactions (id) on delete set null,

  -- Free-form description for UI display ("Animer scène", "Achat 1000 cr.")
  description text,

  -- Provider attribution.
  provider text,
  model text,

  -- LiteLLM linkage when applicable.
  litellm_request_id text,
  litellm_key_alias text,

  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists credit_tx_user_created_idx
  on public.credit_transactions (user_id, created_at desc);
create index if not exists credit_tx_parent_idx
  on public.credit_transactions (parent_tx_id) where parent_tx_id is not null;
create index if not exists credit_tx_litellm_req_idx
  on public.credit_transactions (litellm_request_id)
  where litellm_request_id is not null;

alter table public.credit_transactions enable row level security;

create policy "users read own credit_transactions"
  on public.credit_transactions
  for select
  using (user_id = auth.uid());

-- Inserts come from server-side workers / actions / webhook (service role).
-- No client-side insert.

-- ---------------------------------------------------------------------------
-- Balance: a security-definer function so the UI can call it as the user.
-- Returns the current balance + lifetime stats.
-- ---------------------------------------------------------------------------

create or replace function public.get_credit_balance(p_user_id uuid)
returns table (
  balance numeric,
  lifetime_granted numeric,
  lifetime_spent numeric,
  pending_holds numeric
)
language sql
security definer
set search_path = public
as $$
  select
    coalesce(sum(amount_credits), 0)::numeric as balance,
    coalesce(sum(case when kind = 'grant' then amount_credits else 0 end), 0)::numeric as lifetime_granted,
    coalesce(sum(case when kind in ('hold', 'debit') then -amount_credits else 0 end), 0)::numeric as lifetime_spent,
    coalesce(
      sum(case when kind = 'hold'
               and not exists (
                 select 1 from public.credit_transactions c2
                 where c2.parent_tx_id = credit_transactions.id
                   and c2.kind in ('commit', 'refund')
               )
          then -amount_credits else 0 end),
      0
    )::numeric as pending_holds
  from public.credit_transactions
  where user_id = p_user_id;
$$;

grant execute on function public.get_credit_balance(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- LiteLLM virtual key per user. Created once at signup; carries the budget.
-- ---------------------------------------------------------------------------

create table if not exists public.user_llm_keys (
  user_id uuid primary key references auth.users (id) on delete cascade,
  litellm_key text not null,           -- the sk-litellm-... bearer token
  litellm_key_alias text,              -- friendly alias if set
  monthly_budget_usd numeric(8, 4) not null default 2.0,
  created_at timestamptz not null default now(),
  last_synced_at timestamptz
);

alter table public.user_llm_keys enable row level security;

create policy "users read own llm_key"
  on public.user_llm_keys
  for select
  using (user_id = auth.uid());

-- Note: no INSERT/UPDATE policy. Key provisioning runs server-side only.
