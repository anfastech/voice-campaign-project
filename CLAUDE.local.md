# Local Development Notes

## Local Setup

### Database
- Supabase local: `supabase start` (exposes PostgreSQL at `127.0.0.1:54322`)
- Local DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:54322/postgres`
- Query DB via: `docker exec supabase_db_voice-campaign-dashboard psql -U postgres -d postgres -c "SQL"`
- `psql` is not installed directly; use the Supabase Docker container
- Prisma client uses `@prisma/adapter-pg` (pg Pool), so standalone `new PrismaClient()` without the adapter fails

### Production Database
- Supabase cloud: `aws-1-ap-southeast-1.pooler.supabase.com`
- Use port 5432 (direct) for migrations, port 6543 (pooler) for app connections
- Check status: `DATABASE_URL="..." npx prisma migrate status`
- Deploy: `DATABASE_URL="..." npx prisma migrate deploy`
- Baseline existing tables: `DATABASE_URL="..." npx prisma migrate resolve --applied <name>`

### Dev Server
- `npm run dev` starts on port 3000 with Turbopack
- Webhooks can't reach localhost; APP_URL points to Vercel for webhook callbacks
- Campaign call sync uses polling (10s interval on client campaigns page) as a workaround

### Vercel Deployment
- Auto-deploys on push to `main`
- Domain: `voiceai-pro.vercel.app`
- Build command: `prisma generate && next build`
- Must set all env vars in Vercel dashboard (see CLAUDE.md for list)

## Common Pitfalls

### Ultravox API
- Voice names are case-sensitive and Ultravox-specific (Mark, Emily, etc.), NOT ElevenLabs (rachel, adam)
- `getCall()` returns `recording: None` and empty `transcript` even when they exist
- Must use `/calls/{id}/messages` for transcript and HEAD `/calls/{id}/recording` for recording detection
- Agent `callTemplate` wrapper is required; fields go inside it, not at top level
- `selectedTools` uses `{ toolName: 'hangUp' }`, not `{ builtInTool: 'hangUp' }`
- Minimum call duration is 120 seconds (Ultravox enforces this)
- Agent names must be alphanumeric + underscore/dash, max 64 chars

### Auth & Routing
- Client users get 403 from any `/api/calls/*` route (admin-only paths)
- Client features need routes under `/api/client/` with `getClientAgentIds()` ownership check
- `proxy.ts` enforces role-based routing; not a standard Next.js middleware file

### Recording Playback
- Ultravox recordings are WAV format (not MP3)
- Use `Content-Disposition: inline` for browser playback, not `attachment`
- wavesurfer.js needs `credentials: 'same-origin'` in fetchParams for auth cookies
- React StrictMode double-mounts cause abort errors in wavesurfer; use `destroyed` flag pattern
- AudioPlayer exposes `seekTo` via `forwardRef`/`useImperativeHandle` for per-message playback

### Call Data Sync
- Sync filter must include missing `recordingAvailable` and `duration`, not just missing transcript
- Otherwise completed calls with stale data never get re-synced
- Sync cap: 5 concurrent calls per page load to avoid rate limiting
