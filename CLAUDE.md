# Voice Campaign Dashboard

AI-powered outbound voice campaign management platform. Multi-tenant: admins manage clients, clients get a restricted portal.

## Tech Stack

- **Framework**: Next.js 16 (App Router, Turbopack)
- **Language**: TypeScript (strict mode)
- **Database**: PostgreSQL via Prisma ORM v7 with `@prisma/adapter-pg`
- **Auth**: NextAuth.js v5 (JWT strategy, credentials provider)
- **Frontend**: React 19, TailwindCSS 4, Shadcn/ui (Radix), TanStack React Query v5
- **Voice AI**: Ultravox (primary), Twilio for PSTN
- **AI**: Anthropic Claude API (agent generation, call summaries)
- **Audio**: wavesurfer.js for waveform playback

## Commands

```bash
npm run dev          # Start dev server (Turbopack)
npm run build        # prisma generate && next build
npm run lint         # ESLint
npm test             # Vitest
npx prisma studio    # DB browser
npx prisma migrate dev  # Create/apply migrations (local)
npx prisma migrate deploy  # Apply migrations (production)
```

## Project Structure

```
src/
  app/
    api/                    # REST API routes
      calls/                # Admin call management + recording/messages
      campaigns/            # Admin campaign CRUD + start/pause/cancel/sync
      agents/               # Admin agent CRUD + sync/test/diagnose/tools
      contacts/             # Contact CRUD + CSV/GSheet import
      client/               # Client-scoped API (mirrors admin routes)
        calls/[id]/recording/  # Client recording proxy (auth-scoped)
        calls/[id]/messages/   # Client messages with timestamps
        conversations/         # Client call list with backfill sync
        campaigns/             # Client campaign management
      webhooks/ultravox/    # Webhook handler (HMAC verified)
      cron/campaigns/       # Scheduled campaign processor
    (dashboard)/            # Admin pages (analytics, agents, campaigns, etc.)
    client/                 # Client portal pages
  lib/
    providers/
      ultravox.ts           # Ultravox provider implementation
      types.ts              # VoiceProviderService interface
      index.ts              # Provider factory (getProvider)
    services/               # Business logic layer
      agent-service.ts      # Agent CRUD + provider sync
      campaign-service.ts   # Campaign lifecycle + batch calling
      campaign-sync-service.ts  # Scheduled campaign processing
      call-service.ts       # Call listing with filters
      webhook-service.ts    # Call event processing + stats
      analytics-service.ts  # Dashboard metrics
      knowledge-base-service.ts  # KB document management
      summary-service.ts    # Claude-powered call summaries
      workflow-engine.ts    # Event-driven automation
    auth.ts                 # NextAuth config
    auth-utils.ts           # requireAuth(), requireAdmin()
    prisma.ts               # Prisma client singleton (pg adapter)
  components/
    conversations/          # Chat transcript, audio player, conversation list
    ui/                     # Shadcn/ui components
  proxy.ts                  # Middleware: route protection by role
```

## Architecture Decisions

### Multi-tenant Auth & Routing

Two user types: `admin` (User table) and `client` (Client table). The proxy middleware (`src/proxy.ts`) enforces:
- Clients can only access `/client/*` pages and `/api/client/*` endpoints
- Clients hitting `/api/calls/*` (admin routes) get 403
- Always create client-scoped API routes under `/api/client/` for client features

### Ultravox Voice Provider

Ultravox is the primary (and currently only active) voice provider. Key patterns:

- **Agent sync**: agents are created/synced to Ultravox via `POST /agents` with a `callTemplate` wrapper
- **Call creation**: deployed agents use `POST /agents/{id}/calls`, inline calls use `POST /calls`
- **Tools**: use `{ toolName: 'hangUp' }` format (NOT `builtInTool`)
- **First message**: use `firstSpeakerSettings: { agent: { text } }` (NOT `firstSpeaker`)
- **Recordings**: Ultravox `getCall` returns `recording: None` even when recordings exist. Must HEAD `/calls/{id}/recording` to detect (returns 302 if available)
- **Transcripts**: `getCall` returns empty `transcript` field. Must use `/calls/{id}/messages` for actual messages
- **Message format**: `MESSAGE_ROLE_AGENT: text` / `MESSAGE_ROLE_USER: text`
- **System messages**: filter out `(New Call) Respond as if you are answering the phone.`
- **Agent names**: must match `^[a-zA-Z0-9_-]{1,64}$`
- **Voice names**: Ultravox voices (Mark, Emily, Terrence, Ava, etc.), NOT ElevenLabs names (rachel, adam)
- **Duration**: minimum 120 seconds enforced by Ultravox
- **Recording enabled**: always set `recordingEnabled: true` and `languageHint: 'en'` in callTemplate
- **Duplicate agent recovery**: if `createAgent` fails with "already exists", look up by name via `getAgentByName()` and PATCH

### Twilio Integration (Option A)

Single-tenant Twilio setup: admin registers Twilio credentials once at the Ultravox account level. Clients only get assigned phone numbers (stored in `ClientIntegration.phoneNumber`). No per-client Twilio SID/token needed.

### Call Data Backfill

API routes (`/api/calls`, `/api/client/conversations`) sync non-terminal calls on each request. The filter includes calls that are INITIATED/IN_PROGRESS OR missing transcript/recordingAvailable/duration. Uses `Promise.allSettled` with a cap of 5 concurrent syncs.

### Recording Proxy

Recordings are proxied through the app to attach auth. The recording endpoint:
1. Looks up the call's Ultravox ID
2. Fetches from Ultravox `/calls/{id}/recording` with API key
3. Streams the audio back with correct Content-Type (audio/wav)
4. No `recordingAvailable` gate; always tries Ultravox and returns 502 if unavailable

### Structured Messages with Timestamps

The messages endpoints (`/api/calls/[id]/messages`, `/api/client/calls/[id]/messages`) fetch from Ultravox `/calls/{callId}/messages` and return structured data with `startTime`/`endTime` for per-message playback seeking in the waveform player.

## Database

### Migrations

- Local: `npx prisma migrate dev`
- Production: `npx prisma migrate deploy`
- If production has existing tables without migration history, baseline with:
  ```bash
  npx prisma migrate resolve --applied <migration_name>
  ```
- Always use direct connection (port 5432) for migrations, not the pooler (port 6543)

### Key Models

- `User` (admin), `Client` (customer with restricted access)
- `Agent` (voice agent config, synced to Ultravox)
- `Campaign` (DRAFT > SCHEDULED > RUNNING > COMPLETED)
- `Call` (individual call with transcript, recording, summary)
- `Contact`, `ContactGroup`, `Lead`
- `KnowledgeBaseDocument` (synced to Ultravox corpus)
- `Workflow` (event-driven automation)

## Environment Variables

Required for production:
```
DATABASE_URL              # PostgreSQL connection string
ULTRAVOX_API_KEY          # Ultravox API key
APP_URL                   # Public app URL (for webhooks)
AUTH_SECRET               # NextAuth JWT signing secret
TWILIO_PHONE_NUMBER       # Default outbound caller ID
ANTHROPIC_API_KEY         # Claude API for summaries/generation
NEXT_PUBLIC_APP_URL       # Client-side app URL
NEXT_PUBLIC_APP_NAME      # Display name
```

Optional:
```
ULTRAVOX_BASE_URL         # Defaults to https://api.ultravox.ai/api
ULTRAVOX_WEBHOOK_SECRET   # Webhook HMAC verification
NEXTAUTH_SECRET           # Alias for AUTH_SECRET
CRON_SECRET               # Cron endpoint auth
TWILIO_ACCOUNT_SID        # For listing available numbers
TWILIO_AUTH_TOKEN          # For listing available numbers
```

## Conventions

- API routes delegate to service layer (`src/lib/services/`)
- Client-scoped routes always under `/api/client/`
- Prisma queries use `include` (not `select`) for full model access in list endpoints
- Call sync mutates the query result in-place via `Object.assign` before returning
- All voice provider operations go through the `VoiceProviderService` interface
- Error responses use `NextResponse.json({ error: '...' }, { status: N })`
