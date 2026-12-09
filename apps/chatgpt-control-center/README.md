# ChatGPT Control Center

Standalone dashboard application. It is not part of Tabegoro.

## Architecture
- Static frontend with same-origin serverless API routes.
- Private Vercel deployment protection (SSO).
- Dedicated Supabase project for persistent tasks, encrypted integration credentials, snapshots, and reports.
- AES-256-GCM encryption for stored integration secrets. The encryption key is a Vercel environment secret and is never sent to the browser.
- Daily and weekly reports are created by Vercel Cron. Schedules use UTC: daily 00:05 JST, weekly Monday 09:00 JST.

## Required Vercel environment variables
- SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY
- CCC_ENCRYPTION_KEY (base64-encoded 32-byte random key)
- CRON_SECRET (high-entropy random value)

## Integration credentials entered in the dashboard
- OpenAI: an OpenAI Admin API key with organization Usage/Costs access. Project API keys are not sufficient for organization Usage endpoints.
- GitHub: a fine-grained token limited to selected repositories with Contents: read and Metadata: read.
- Vercel: an access token with permission to read the selected team's project/deployment data.

Credentials are tested server-side, encrypted before storage, and never returned in API responses. They are not stored in localStorage or rendered back into HTML.

## Database
Apply the SQL migration in supabase/migrations only to a new, dedicated Supabase project. Do not apply it to Tabegoro's existing database.

## Data boundaries
- ChatGPT consumer app conversations, plan usage limits, hidden tasks, reasoning, and internal model/token telemetry are not exposed by the public Platform Usage API.
- OpenAI API organization costs and usage are separate from ChatGPT app plan usage.
- GitHub commits and Vercel deployment states reflect only configured repositories/projects.
