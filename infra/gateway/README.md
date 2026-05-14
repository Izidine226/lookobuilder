# LiteLLM gateway (`spaagl-gateway`)

OpenAI-compatible proxy for chat/text models. One container + one
Postgres. Sits between our Next.js app and the upstream providers
(Gemini, OpenAI, xAI Grok).

## Why it's here

- **Per-user budgets**: each user gets a virtual key with a $2/30d cap.
  The gateway rejects requests once the budget is exhausted (HTTP 429),
  no app-side accounting needed for text models.
- **Unified spend metering**: every successful call POSTs to our app's
  `/api/litellm-webhook` so the Supabase `credit_transactions` ledger
  stays the source of truth.
- **Hot-swap providers**: change `model_name` → `model` mapping in
  `config.yaml` and restart; the app keeps calling `gemini-2.5-pro`.

## Bootstrap (local dev)

```bash
cd infra/gateway

# 1. Create your env file
cp .env.example .env

# 2. Fill in the secrets
openssl rand -hex 32   # → paste into LITELLM_MASTER_KEY
openssl rand -hex 32   # → paste into LITELLM_WEBHOOK_SECRET (also into apps/web/.env.local)

# 3. Boot
docker compose up -d

# 4. Verify
curl http://localhost:4000/health/liveliness
# → {"alive":true}
```

## Mint a key for a user (manually, before signup hook)

```bash
curl http://localhost:4000/key/generate \
  -H "Authorization: Bearer $LITELLM_MASTER_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "key_alias": "looko-<user-uuid>",
    "max_budget": 2.0,
    "budget_duration": "30d",
    "metadata": { "looko_user_id": "<user-uuid>" }
  }'
# → { "key": "sk-litellm-...", "key_alias": "..." }
```

For automatic provisioning, the auth callback in
`apps/web/src/app/(auth-pages)/auth/callback/route.ts` calls
`ensureLiteLlmKey(userId)` on every login — idempotent.

## Test the webhook loop

```bash
KEY=sk-litellm-...   # from /key/generate above

curl http://localhost:4000/v1/chat/completions \
  -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"gemini-2.5-flash","messages":[{"role":"user","content":"hi"}]}'

# Then check the ledger picked it up:
psql postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  -c "select created_at, kind, amount_credits, model from credit_transactions order by created_at desc limit 3;"
```

## Production notes

- Set `LOOKO_WEBHOOK_URL` to your prod app URL.
- Put the gateway behind a reverse proxy with TLS — the master key is
  bearer-token auth.
- Bump `--num_workers` in `docker-compose.yml` `command:` for more
  throughput.
- Persist `gw_data` volume to durable storage (the spend logs are
  audit-grade).
