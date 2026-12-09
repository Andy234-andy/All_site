# ChatGPT Control Center

Standalone dashboard application. It is not part of Tabegoro.

## Architecture
- Static frontend with same-origin serverless API routes.
- Vercel Authentication deployment protection (SSO).
- Dedicated Supabase project for persistent tasks, encrypted integration credentials, snapshots, and reports.
- AES-256-GCM encryption for integration credentials. The encryption key is a Vercel environment secret and is never sent to the browser.
- A dedicated Supabase Edge Function accepts database requests only from the Vercel server using a high-entropy bearer secret. The function reads Supabase's server-only secret key from its runtime environment; no database admin key is copied into Vercel.
- Daily reports run at 00:05 JST. On Mondays, the same daily run also creates a weekly report. This uses one Vercel Cron schedule.

## Required Vercel environment variables
- SUPABASE_URL
- SUPABASE_PUBLISHABLE_KEY
- CONTROL_CENTER_API_SECRET
- CCC_ENCRYPTION_KEY (base64-encoded 32-byte random key)
- CRON_SECRET (high-entropy random value)

## Integration credentials entered in the dashboard
- OpenAI: an OpenAI Admin API key with organization Usage/Costs access. Project API keys are not sufficient for organization Usage endpoints.
- GitHub: a fine-grained token limited to the selected repositories with Contents: read and Metadata: read.
- Vercel: an access token with permission to read the selected team's project/deployment data.

Credentials are tested server-side, encrypted before storage, and never returned in API responses.

## Database
Migration in supabase/migrations is applied only to a dedicated Supabase project, not Tabegoro's database. All tables have RLS enabled and deny access to anon/authenticated roles; only the Supabase server-side proxy uses a secret key.

## Data boundaries
- ChatGPT consumer app conversations, plan usage limits, hidden tasks, reasoning, and internal model/token telemetry are not exposed by the public Platform Usage API.
- OpenAI API organization costs and usage are separate from ChatGPT app plan usage.
- GitHub commits and Vercel deployment states reflect only configured repositories/projects.
