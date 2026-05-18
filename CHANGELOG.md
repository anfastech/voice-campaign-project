# Changelog

All notable changes to this project will be documented in this file.

## [2026-05-18] HubSpot Single-Tenant via Env Var

### Changed
- HubSpot integration is now **env-driven, single-tenant**. The `HUBSPOT_ACCESS_TOKEN` env var holds one Private App token that is used for every client.
- Per-client UI no longer prompts for a token. The Connect button just registers the client against the shared portal.
- `pushCallEngagement` and `importContacts` now read the token from `process.env.HUBSPOT_ACCESS_TOKEN` instead of `HubspotIntegration.accessToken`. The DB column is kept (set to the literal `env-managed`) so existing schema/migrations stay valid.

### Added
- `getHubspotAccessToken()` and `isHubspotConfigured()` helpers in `hubspot-service.ts`
- `pushCallEngagement` short-circuits with `hubspot_not_configured` when the env var is missing
- Test coverage for env-only mode (34 tests pass)

### Removed
- Token input field and show/hide eye toggle on the admin HubSpot page
- `accessToken` body requirement on `PUT /api/clients/:id/hubspot`

## [2026-05-18] HubSpot Tests + Per-Client + Admin Console

### Added
- First test suite in the repo (`src/lib/integrations/hubspot.test.ts`, `src/lib/services/hubspot-service.test.ts`) — 33 tests covering the HubSpot REST client and service routing logic
- Coverage: `hubspot.ts` REST client 97% lines, `hubspot-service.ts` push/render helpers fully covered (CRUD functions untested for now — thin Prisma wrappers)

### Changed

### Changed (breaking, no data loss — table was empty)
- HubSpot integration is now **per-client**, not per-admin. Each `Client` can connect their own HubSpot portal. Admin manages every client's connection from one page.
- `HubspotIntegration.userId` → `clientId` (unique, FK to `Client`)
- `pushCallEngagement` now routes to the correct client's HubSpot based on `Contact.hubspotClientId`

### Added
- `Contact.hubspotClientId` column + index — tags each imported contact with the client whose HubSpot it came from
- Admin overview API `GET /api/admin/hubspot` — returns every client (owned by the admin) with HubSpot status, portalId, last-sync timestamp, imported-contact count, plus summary tiles
- Per-client API routes (admin-only): `GET/PUT/DELETE /api/clients/[id]/hubspot` and `POST /api/clients/[id]/hubspot/import`
- Admin page at `/integrations/hubspot` — single console listing every client with expandable rows for connect / import / disconnect; summary tiles for total clients, connected count, and total imported contacts
- Sidebar entry "HubSpot" under admin items, linking to the new page
- Imported contacts now grouped per client (`HubSpot · <client name>`) instead of a single shared group

### Removed
- `/api/integrations/hubspot` and `/api/integrations/hubspot/import` (replaced by per-client routes)
- HubSpot card on `/settings` (moved to its own page)
- `src/components/integrations/HubspotCard.tsx` (functionality folded into the new admin page)

### Migration
- `prisma/migrations/20260518120000_hubspot_per_client` — drops `HubspotIntegration.userId`, adds `clientId` (unique + FK), adds `Contact.hubspotClientId` column + index

## [2026-05-17] HubSpot Integration (superseded by 2026-05-18)

### Added
- Initial HubSpot integration at the admin user level (later refactored to per-client)
- HubSpot REST client `src/lib/integrations/hubspot.ts`: token verification, paginated contact iteration, phone search, Note engagement creation (Note → Contact association type 202)
- Service layer `src/lib/services/hubspot-service.ts` with `connect`, `disconnect`, `getIntegration`, `importContacts`, `pushCallEngagement`
- Best-effort push to HubSpot on every COMPLETED/FAILED/NO_ANSWER call: Note containing call status, agent, campaign, duration, cost, summary, and (truncated) transcript

### Migration
- `prisma/migrations/20260517120000_add_hubspot_integration` — adds `HubspotIntegration` table and `Contact.hubspotContactId` column + index

## [2026-04-13] Waveform Audio Player, Per-Message Playback, Recording Fixes

### Added
- Waveform audio player using wavesurfer.js with real audio visualization, seek, and mute controls
- Per-message timestamps fetched from Ultravox `/calls/{id}/messages` endpoint
- Seek-to-play buttons on each message bubble to jump to that moment in the recording
- Client-scoped recording route (`/api/client/calls/[id]/recording`) to fix 403 for client users
- Client-scoped messages route (`/api/client/calls/[id]/messages`) for structured transcript with timestamps
- Duplicate agent recovery via `getAgentByName()` lookup when Ultravox returns "already exists"
- Client campaign sync endpoint (`/api/client/campaigns/[id]/sync`)
- Polling-based call status sync (10s interval) for running campaigns on client page

### Fixed
- Recording proxy returns correct Content-Type (`audio/wav`) and uses `inline` disposition
- Removed `recordingAvailable` gate on recording endpoint; always tries Ultravox
- Call sync filter now backfills missing `recordingAvailable` and `duration`, not just missing transcript
- Transcript parsing handles Ultravox `MESSAGE_ROLE_AGENT`/`MESSAGE_ROLE_USER` format
- Internal `(New Call)` system messages filtered from transcript display
- Ultravox `selectedTools` uses `{ toolName: 'hangUp' }` (was `builtInTool`)
- Agent first message uses `firstSpeakerSettings` (was `firstSpeaker`)
- All call templates include `recordingEnabled: true` and `languageHint: 'en'`
- Inline calls include `hangUp` tool in `selectedTools`
- Recording detection via HEAD on `/calls/{id}/recording` (Ultravox `getCall` returns `recording: None`)
- Transcript fetched from `/calls/{id}/messages` (Ultravox `getCall` returns empty transcript)

### Changed
- Twilio integration simplified to Option A: admin registers once, clients get assigned phone numbers
- `VoiceCallConfig` no longer carries `twilioAccountSid`/`twilioAuthToken`, only `twilioPhoneNumber`
- Campaign service reads phone number from `ClientIntegration.phoneNumber`
- Production DB migrated: baselined 6 migrations, applied `ultravox_replace_elevenlabs`
- Fixed invalid ElevenLabs voice names in production (e.g. `rachel` to `Mark`)

---

## [2026-04-12] Fix: Campaign calls use per-client Twilio credentials

### Fixed
- Campaign call execution now looks up Twilio credentials from the client's `ClientIntegration` record (via Agent -> ClientAgent -> Client -> ClientIntegration) instead of only checking environment variables
- Campaigns no longer fail with "Twilio credentials required" when credentials are saved in the client's Phone Integration settings
- `VoiceCallConfig` extended with optional `twilioAccountSid`, `twilioAuthToken`, `twilioPhoneNumber` fields
- Ultravox provider `createCall()` prefers per-client credentials and falls back to `process.env.TWILIO_*` environment variables

---

## [2026-04-12] Voice Provider Migration: Ultravox

### Changed
- Replaced ElevenLabs with Ultravox as the sole voice provider
- Agent creation now defaults to Ultravox provider with Mark voice
- Knowledge base system migrated from ElevenLabs documents to Ultravox Corpora
- Webhook handler rewritten with HMAC-SHA256 signature verification
- Voice options updated to Ultravox voices (Mark, Emily, Luna, Aria, Tanya, James, Sofia)
- Call recording route now proxies from Ultravox recording URLs

### Added
- WebRTC browser-based test calls for agents (no phone number required)
- Ultravox agent lifecycle management (create, update, delete, sync)
- Corpus-based knowledge base with text, URL, and file sources
- Outbound call error when Twilio credentials are not configured

### Removed
- ElevenLabs provider, MCP bridge, and connection pool
- ElevenLabs webhook endpoint
- VAPI provider and related dead code
- ElevenLabs MCP server from project MCP config

---

## [2026-04-05] — Admin Platform Restructure, Workflow Engine & Settings Cleanup

### Changed
- **Sidebar restructured** into 3 groups: **Overall** (Live Monitor, Analytics, Workflows), **Agents** (Your Agents, Knowledge Base), **Admin** (Clients, Contacts, Branding, Custom Menu, Settings)
- **Conversations, Campaigns, Leads** moved into **Client detail page** as tabbed views — scoped to each client's assigned agents
- **Settings page** cleaned up: removed fake notification toggles (useState-only), removed duplicate usage stats. Webhook URL/secret now editable and persisted to database.
- **Workflows page** rewritten with proper shadcn/Tailwind (was inline `style={{}}`)
- **Live Monitor page** rewritten with proper shadcn/Tailwind (was inline `style={{}}`)

### Added
- **Workflow execution engine** (`src/lib/services/workflow-engine.ts`) — workflows now actually fire on call.completed, call.failed, call.no_answer, campaign.completed events
- Webhook action sends JSON payload with call/contact/agent/campaign data
- Tag contact action adds tags to contacts on matching events
- Add-to-campaign action enrolls contacts into other campaigns
- Engine wired into ElevenLabs webhook handler and generic processCallEvent
- **Client detail tabs** — Overview, Conversations, Campaigns, Leads per client
- **Per-client API routes**: `/api/clients/[id]/conversations`, `/api/clients/[id]/campaigns`, `/api/clients/[id]/leads`
- **webhookUrl/webhookSecret** fields on BrandingSettings schema (editable from Settings page)
- **Settings PATCH endpoint** for saving webhook config to DB

### Removed
- Orphan redirect pages: `/dashboard`, `/calls`, `/account`
- Top-level `/conversations`, `/campaigns`, `/leads` admin pages (now per-client)
- Fake notification preferences (were never persisted)
- Duplicate usage dashboard in Settings (already shown in Analytics)

---

## [2026-04-05] — Topics, Knowledge Base, Analytics, Branding & Agent Settings

### Added
- **Topics system** — Admin creates topics, tags calls with them, clients see topic breakdown chart and list
  - Topic model (name, color) with CallTopic many-to-many join to Call
  - Admin CRUD: `GET/POST /api/topics`, `DELETE /api/topics/[id]`
  - Tag calls: `PATCH /api/calls/[id]/topics`
  - Client analytics: `GET /api/client/analytics/topic-breakdown`
  - TopicBreakdownChart component (horizontal bar chart)
  - Client topics page: `/client/topics`
- **Knowledge Base (client access)** — Clients can browse and add TEXT/URL docs for their agents
  - `GET/POST /api/client/knowledge-base`, `DELETE /api/client/knowledge-base/[id]`
  - Client KB page with add form, sync status badges, delete own docs
  - KnowledgeBaseDocument.clientId tracks client-created docs
- **More analytics** — 3 new toggleable widgets
  - Total Call Minutes KPI card
  - Contacts Reached KPI card
  - Reason Call Ended donut chart (from metadata.termination_reason or status)
  - ReasonEndedChart component
  - `GET /api/client/analytics/reason-ended`
- **Per-client branding** — Admin sets per-client colors, logo, platform name
  - ClientBranding model (platformName, logoUrl, primaryColor, accentColor)
  - Admin editor: `GET/PATCH /api/clients/[id]/branding`
  - Client resolver: `GET /api/client/branding` (merges client → admin fallback)
  - ClientBrandingEditor component on admin client detail page
  - Client sidebar shows client's logo and platform name
- **Agent settings (client view)** — Clients can view agent details and optionally edit
  - Agent detail page: `/client/agents/[id]` — shows prompt, voice, stats
  - `GET/PATCH /api/client/agents/[id]` — edit gated by `editSettings` config flag
  - Agent cards now clickable links to detail page
- **Dashboard config expanded** — New toggleable sections: Knowledge Base, Topics. New analytics features: totalCallMinutes, contactsReached, reasonCallEnded. Agent sub-features: viewDetails, editSettings.

---

## [2026-04-05] — ChatDash-Style Client Dashboard Customization

### Added
- **Per-client dashboard config** — Agencies can customize what each client sees via toggle switches on the client detail page
- **Section-level toggles** — Enable/disable Analytics, Conversations, Contacts, Campaigns, Leads, Agents per client
- **Analytics sub-feature toggles** — Control individual widgets: KPI cards, charts, lead pipeline, agent comparison table
- **Live preview** — Admin clicks "Preview" to open a new tab showing exactly what the client will see
- **Preview banner** — Fixed bar at top in preview mode with close button
- **`dashboardConfig` JSON field** on Client model — stores per-client config, null = everything visible (backward compatible)
- **Config API routes** — `GET/PATCH /api/clients/[id]/dashboard-config` (admin), `GET /api/client/dashboard-config` (client)
- **DashboardConfigEditor component** — Reusable admin UI with section toggles, expandable analytics features, save/preview buttons
- **`src/lib/dashboard-config.ts`** — Shared types, Zod schema, defaults, SECTION_REGISTRY, resolveDashboardConfig()

### Changed
- Client sidebar now reads dashboard config and filters nav items dynamically
- Client dashboard conditionally renders each widget based on config
- KPI grid adapts columns based on number of enabled stat cards
- Client layout wrapped in Suspense for useSearchParams compatibility

---

## [2026-04-05] — Campaign Scheduling, Auto-Start, Group-Based Creation & Agent End-Call

### Added
- **Campaign 3-mode scheduling** — "Start immediately" (auto-starts calls), "Schedule for later" (date/time picker), "Save as Draft" (manual start)
- **Auto-start on creation** — Selecting "Start immediately" creates the campaign and kicks off calls in one step, no extra Start button needed
- **Scheduled campaign auto-launch** — Cron job (`/api/cron/campaigns`) runs every minute to auto-start campaigns whose scheduled time has passed
- **Group-based campaign creation** — Select a contact group (from CSV/GSheet import) to create campaigns in one click instead of picking contacts individually
- **Auto-group on import** — CSV and Google Sheets imports now auto-create a ContactGroup named after the file/sheet, grouping all imported contacts together
- **Campaign name auto-fill** — Selecting a group auto-fills the campaign name with the group name (editable)
- **Client contact groups API** — `GET /api/client/contact-groups` returns groups with member counts and contact IDs
- **Google Sheets import accepts `name` param** — Custom name for the import group
- **ElevenLabs `end_call` system tool** — Agents can now programmatically hang up after qualifying a lead or completing the conversation objective
- **Cancelled filter** in conversation list dropdown
- **vercel.json** with cron configuration for scheduled campaigns
- Schedule dates displayed in dd/mm/yy format

### Changed
- Client campaign dialog redesigned: "By Group" / "Individual" contact selection modes
- Client campaign creation refactored to use shared `createCampaign` service (DRY)
- Admin campaign creation page updated with 3-mode launch selector
- Submit button text changes contextually: "Create & Start", "Schedule Campaign", "Save as Draft"
- `importContacts` service now accepts `sourceName` and `sourceType` options for auto-group creation

---

## [2026-04-05] — Cost/Provider Data Hidden from Clients & Agent Workflow

### Changed
- **Removed all cost data from client UI** — Total Cost, Cost/Success, Cost Breakdown chart, per-agent cost column, per-campaign cost, and CSV export cost column all removed from client dashboard and campaigns page
- **Stripped cost from client APIs** — `/api/client/analytics`, `/api/client/analytics/agent-comparison`, `/api/client/campaigns`, `/api/client/campaigns/[id]` no longer return cost fields
- **Removed provider info from client APIs** — `/api/client/agents` no longer exposes `voice` (provider-specific); `/api/client/campaigns/[id]` no longer exposes agent voice
- **Enhanced client agents page** — Richer agent cards showing call count, campaign count, language; empty state with clear messaging; dedicated agent relationship

### Notes
- Cost, pricing, and provider details are now **agency-only** (admin dashboard)
- Client dashboard KPI row reduced from 6 to 4 cards (calls, successful, success rate, duration)
- Campaign summary stats replaced "Total Cost" with "Scheduled" count
- Lead pipeline replaced "Pipeline Value" with "Conversion Rate %"

---

## [2026-04-04] — Google Sheets Import & Campaign Scheduling

### Added
- **Google Sheets import** — Both admin and client can import contacts from a public Google Sheet URL
  - New API endpoint `POST /api/contacts/import-gsheet` extracts sheet ID, fetches CSV export, imports contacts
  - Admin CsvImportDialog updated with CSV/Google Sheets tab toggle
  - Client contacts page gets "Google Sheets" button with import dialog
- **Campaign scheduling for admin** — Step 4 of campaign creation wizard now has "Start as Draft" / "Schedule" toggle with datetime picker
  - Summary shows scheduled date or "Draft (manual start)"
  - Button text changes to "Schedule Campaign" when date is set

---

## [2026-04-04] — Client Campaign Management & Rich Analytics Dashboard

### Added
- **Rich analytics dashboard** — Rebuilt client dashboard (`/client/dashboard`) with full analytics:
  - 6 KPI stat cards (Total Calls, Successful, Success Rate, Avg Duration, Total Cost, Cost/Success)
  - Lead pipeline row with color-coded status cards and pipeline value
  - Call outcomes pie chart, call volume line chart, success rate trend
  - Call volume heatmap (hour x day-of-week)
  - Cost breakdown bar chart
  - Agent comparison table with CSV export
  - Date range preset selector (Today, 7d, 30d, 90d, All Time)
- **Campaign management for clients** — Clients can now create, start, pause, and schedule campaigns:
  - Create Campaign dialog with agent selection, multi-select contacts with search, schedule toggle, and advanced settings (max retries, retry delay, calls/min)
  - Contextual Start/Resume/Pause action buttons per campaign status
  - Campaign stats on each card (contacts, completed/successful/failed calls, cost)
  - Summary stats row (Total Campaigns, Running, Completed, Total Cost)
- **Client analytics APIs** — 5 new endpoints scoped to client's assigned agents:
  - `/api/client/analytics/call-outcomes` — Call status breakdown with date range filtering
  - `/api/client/analytics/call-volume` — Daily volume + heatmap mode
  - `/api/client/analytics/cost-breakdown` — Daily cost trend
  - `/api/client/analytics/agent-comparison` — Per-agent metrics
  - `/api/client/analytics/lead-stats` — Lead pipeline statistics
- **Client campaign APIs** — POST campaign creation, start, pause endpoints:
  - `POST /api/client/campaigns` — Create with agent/contact validation
  - `POST /api/client/campaigns/[id]/start` — Start campaign
  - `POST /api/client/campaigns/[id]/pause` — Pause campaign
  - `GET /api/client/campaigns/[id]` — Campaign details

### Changed
- **Analytics overview API** (`/api/client/analytics`) — Added successRate, costPerSuccess, contactsReached, totalDuration fields and date range support

---

## [2026-04-03] — Leads Pipeline, Custom Menu & Client Polish

### Added
- **Leads system** — `Lead` model with pipeline stages (NEW → CONTACTED → QUALIFIED → PROPOSAL → WON/LOST), score, value, tags, notes. Contacts convert to leads.
- **Admin Leads page** (`/leads`) — Status filter tabs, stats row, color-coded badges, expandable cards with inline editing.
- **Client Leads page** (`/client/leads`) — Read-only lead view, contact-to-lead conversion via "Convert to Lead" button.
- **Custom Menu** (`/menu`) — Admin adds custom nav items (label, URL, icon, position) that appear in client sidebar. Supports external links.
- **Client sidebar dynamic menu** — Fetches custom menu items from API, renders with Lucide icons, external link indicator.
- **Client Contacts** (`/client/contacts`) — Functional page: search, add contact dialog, convert-to-lead action, call count badges.
- **Client Campaigns** (`/client/campaigns`) — Functional page: campaign cards with status badges, progress bars, agent info.
- **Separated login flows** — `/login` = client-only (no admin mention), `/admin` = admin-only (hidden URL). Clients never see admin panel exists.
- **APIs** — `/api/leads`, `/api/leads/[id]`, `/api/client/leads`, `/api/client/contacts`, `/api/client/campaigns`, `/api/menu`, `/api/client/menu`.

---

## [2026-04-03] — Per-Client Phone Integration & Dashboard Access

### Added
- **ClientIntegration model** — Per-client Twilio credentials (Account SID, Auth Token, dedicated phone number, webhook URL) stored in DB.
- **Client detail page** — Enhanced with Dashboard Access section (copyable login URL + client email) and Phone Integration section (credential inputs, test connection, save).
- **Integration API** — `GET/PATCH /api/clients/[id]/integration` for CRUD, `POST /api/clients/[id]/integration/test` for Twilio credential validation.
- **Client list** — Shows phone connection status badge with dedicated number when connected.

---

## [2026-04-03] — Agency Platform: Multi-Tenant Transformation

### Added
- **Multi-tenant auth** — NextAuth v5 with dual credential providers (admin-login, client-login). JWT sessions with role-based access control.
- **Login page** (`/login`) — Role selector (Admin/Client), email+password form. No landing page — root redirects to login.
- **Middleware** — Route protection, role-based redirects. Clients can only access `/client/*` routes.
- **Client model** — New Prisma models: Client, ClientAgent (assignment junction), BrandingSettings.
- **Client management UI** — Admin pages to create clients, assign agents, reset passwords, toggle active status.
- **Client dashboard** — Filtered analytics, conversations, agents (read-only) for assigned agents only.
- **ChatDash-style conversation view** — Three-panel layout: conversation list (left), chat bubble transcript with waveform audio player (center), metadata/tags/notes sidebar (right).
- **Admin sidebar** — Added Clients and Branding nav items under "Admin" section.
- **Branding settings** — Platform name, logo, favicon, primary/accent color customization.
- **White-labeled client view** — No provider names (ElevenLabs, Twilio) visible to clients.

### Changed
- **All services** refactored to accept `userId` parameter instead of hardcoded `default-user`.
- **All API routes** extract `userId` from NextAuth session. Zero `default-user` references remain.
- **Header** — Added logout button.

---

## [2026-04-03] — ChatDash-Style Three-Panel Conversation View

### Added
- **ConversationList** (`src/components/conversations/ConversationList.tsx`) — Left panel (320px) with scrollable conversation list, status/period filter dropdowns, refresh button, and skeleton loading states.
- **ChatTranscript** (`src/components/conversations/ChatTranscript.tsx`) — Center panel with chat bubble UI: agent messages left-aligned in muted bubbles, user messages right-aligned in primary bubbles. Includes transcript parser for `"role: message"` format.
- **AudioPlayer** (`src/components/conversations/AudioPlayer.tsx`) — Waveform-style audio player bar with play/pause, seek-by-click, time display, and 80-bar generated waveform visualization with progress coloring.
- **ConversationSidebar** (`src/components/conversations/ConversationSidebar.tsx`) — Right panel (300px) with tab icons, search field, actions (delete), tag add/remove with PATCH mutation, reason-call-ended badge, and note textarea.
- **ConversationPanel** (`src/components/conversations/ConversationPanel.tsx`) — Three-panel container that ties the list, transcript, audio player, and sidebar together with React Query data fetching and 30s auto-refresh.
- **Client conversations page** (`src/app/client/conversations/page.tsx`) — Renders the ConversationPanel with `/api/client/conversations` base path.
- **Client agents page** (`src/app/client/agents/page.tsx`) — Read-only agent card grid showing name, description, and active/inactive badge.
- **Client campaigns page** (`src/app/client/campaigns/page.tsx`) — Placeholder page with "coming soon" messaging.
- **Client contacts page** (`src/app/client/contacts/page.tsx`) — Placeholder page with "coming soon" messaging.

## [2026-04-03] — Client Dashboard: Layout, Sidebar & API

### Added
- **ClientSidebar** (`src/components/layout/ClientSidebar.tsx`) — Client-facing sidebar with Analytics, Conversations, Contacts, Campaigns, and Agents nav items under `/client/*` routes.
- **Client layout** (`src/app/client/layout.tsx`) — Layout wrapper with ClientSidebar and shared Header for all client pages.
- **Client dashboard** (`src/app/client/dashboard/page.tsx`) — Dashboard page showing stat cards (total calls, successful, avg duration, total cost) and assigned agent cards with live refresh.
- **API: `/api/client/agents`** — Returns agents assigned to the authenticated client via `ClientAgent` join table.
- **API: `/api/client/analytics`** — Aggregates call stats (count, success, avg duration, cost) scoped to the client's assigned agents.
- **API: `/api/client/conversations`** — Paginated call list with agent/contact includes, filtered by status, scoped to client's agents.

## [2026-04-03] — API Routes: Session-Based userId

### Changed
- **All API routes** now extract `userId` from the authenticated session via `requireAuth()` instead of using a hardcoded `'default-user'` string.
- **Routes updated**: agents, campaigns, contacts, contacts/import, contacts/bulk, contact-groups, knowledge-base, knowledge-base/[id], agents/[id]/knowledge-base, campaign-templates, workflows, dashboard/stats, dashboard/chart, and all analytics routes (overview, call-analytics, call-outcomes, call-volume, agent-comparison, campaign-performance, cost-breakdown, success-rate).
- **MCP server tools** (agent-tools, campaign-tools) now resolve the admin userId from the database via `getAdminUserIdForMcp()`.
- Admin users use their own `user.id`; client users use `user.adminUserId` to scope data to their admin's tenant.

### Added
- **src/mcp-server/utils.ts** — `getAdminUserIdForMcp()` helper that looks up the first admin user from the database for MCP server (stdio) context.

## [2026-04-03] — White-Label Branding Settings

### Added
- **api/branding/route.ts** — GET/PATCH API for branding settings (platform name, logo URL, favicon URL, primary/accent colors). Admin-only, upserts per user.
- **branding/page.tsx** — Admin branding page with platform identity card (name, logo, favicon), color pickers with hex input, live preview strip, and reset-to-defaults button.

## [2026-04-03] — Client Management UI

### Added
- **clients/page.tsx** — Client list page with card-per-client layout, active/inactive toggle badge, delete button, agent count badge, and empty state.
- **clients/new/page.tsx** — New client form with name, email, password, company name, and notes fields. Redirects to detail page on success.
- **clients/[id]/page.tsx** — Client detail page with client info card, password reset section, agent assignment toggle list, and danger zone for deletion.
- **Sidebar** — Added "Clients" nav item with Building2 icon between "Your Agents" and "Settings".

## [2026-04-03] — NextAuth Credentials Auth for Admin & Client Login

### Added
- **auth.ts** — NextAuth v5 configuration with two Credentials providers (`admin-login` and `client-login`). JWT-based sessions with role/userId/adminUserId claims.
- **auth-utils.ts** — Helper functions: `getSessionUser`, `getAdminUserId`, `requireAuth`, `requireAdmin` for use in API routes and server components.
- **[...nextauth]/route.ts** — API route handler exporting GET/POST from NextAuth handlers.
- **Providers.tsx** — Wrapped app in `SessionProvider` from `next-auth/react` for client-side session access.

## [2026-04-02] — shadcn/ui Clean Dashboard Overhaul

### Changed
- **globals.css** — Stripped all glassmorphism, mesh-bg, gradient-text, glow, shimmer, and live-dot utilities. Replaced oklch color palette with clean hex neutral palette.
- **Sidebar** — Rebuilt as clean white sidebar with shadcn primitives (Separator, cn). Removed decorative gradient blobs and inline styles.
- **Header** — Simplified to minimal title + date/refresh/theme-toggle. Removed breadcrumbs, notification bell, user menu, and subtitle pill.
- **Analytics page** — Replaced 6 KPI cards with 4 clean StatCard components. Replaced gradient date selector with shadcn Buttons. Replaced inline-styled tables with Tailwind classes.
- **VolumeChart** — Converted from stacked bar chart to line chart with shadcn Card wrapper.
- **OutcomeChart** — Wrapped in shadcn Card, replaced oklch colors with CSS variables.
- **CallChart** — Converted to smooth line chart with Latest/Previous comparison.
- **Agents pages** — Replaced gradient buttons with shadcn Button, cards with shadcn Card, form inputs with shadcn Input/Textarea/Select/Switch/Slider/Label.
- **Contacts page** — Replaced inline styles with Tailwind, buttons with shadcn Button, badges with shadcn Badge, inputs with shadcn Input.
- **Campaigns page** — Replaced gradient filter tabs and action buttons with shadcn Button, cards with shadcn Card.
- **Conversations page** — Replaced status badges with Tailwind classes, search/filter with shadcn Input/Select, table rows with hover:bg-muted.
- **Settings page** — Replaced custom toggles with shadcn Switch, wrapped sections in shadcn Card with Separator.
- **Knowledge Base page** — Replaced form inputs with shadcn Input/Textarea/Select, status badges with shadcn Badge, buttons with shadcn Button.

### Added
- **stat-card.tsx** — New reusable StatCard component with trend badges, built on shadcn Card.

## [2026-04-02] — Fix Self-Cancelling Calls (3-Second Drop)

### Fixed
- **APP_URL pointed to dead ngrok tunnel** — Updated from stale ngrok URL to Vercel deployment (`https://voice-agents-dun.vercel.app`). ElevenLabs post-call webhooks were being sent to an unreachable URL, leaving calls stuck in `INITIATED` status.
- **Stuck INITIATED calls cleaned up** — Marked 2 orphaned calls (`cmnh1gtuz`, `cmnh635k6`) as `FAILED` with explanatory error message via SQL.

### Added
- **Agent diagnose API route** (`GET /api/agents/[id]/diagnose`) — Fetches ElevenLabs agent config and recent conversation details to debug call failures. Shows webhook URL mismatch, termination reasons, and transcript data.

## [Unreleased]

### Added — Contacts: Groups, Agent Assignment, Sidebar

- **Schema** (`prisma/schema.prisma`) — Added three new models: `ContactGroup` (folder-like groups per user), `ContactGroupMember` (many-to-many contact↔group), `ContactAgentAssignment` (many-to-many contact↔agent). Added reverse relations to `Contact`, `Agent`, and `User`. Applied via `npx prisma db push`.
- **Contact Group Service** (`src/lib/services/contact-group-service.ts`) — New service with `listContactGroups`, `createContactGroup`, `updateContactGroup`, `deleteContactGroup`, `addContactsToGroup`, `removeContactsFromGroup`.
- **Contact Service** (`src/lib/services/contact-service.ts`) — Extended `listContacts` with `groupId`, `agentId`, `tag`, `doNotCall` filters (fixed previously broken tag/DNC params). `getContact` and `listContacts` now include `groupMemberships` and `agentAssignments` in their includes. `deleteContact` now cleans up group memberships and agent assignments before deleting. Added `assignContactsToAgent` and `unassignContactsFromAgent` helpers.
- **API Routes** — Four new routes: `GET/POST /api/contact-groups`, `PATCH/DELETE /api/contact-groups/[id]`, `POST/DELETE /api/contact-groups/[id]/members`, `POST /api/contacts/bulk` (bulk ops: addToGroup, removeFromGroup, assignAgent, unassignAgent, delete, markDnc, unmarkDnc). Updated `GET /api/contacts` to pass `groupId`, `agentId`, `tag`, `doNotCall` params through to the service.
- **Sidebar** (`src/components/layout/Sidebar.tsx`) — Added "Contacts" as 6th nav item (position 3, between Conversations and Knowledge Base) with `Users` icon.
- **ContactGroupSidebar** (`src/components/contacts/ContactGroupSidebar.tsx`) — Left panel (220px) showing "All Contacts", "Shared", and each group with member count, plus inline rename/delete and a "New Group" button.
- **GroupManageDialog** (`src/components/contacts/GroupManageDialog.tsx`) — Modal for creating or renaming a contact group (name + description).
- **AgentAssignDialog** (`src/components/contacts/AgentAssignDialog.tsx`) — Modal for assigning a selection of contacts to a specific agent.
- **BulkActionsBar** (`src/components/contacts/BulkActionsBar.tsx`) — Floating bottom bar that appears when contacts are selected; supports Add to Group, Assign Agent, Mark DNC, and Delete in bulk.
- **Contacts Page** (`src/app/(dashboard)/contacts/page.tsx`) — Full rewrite: group sidebar on the left, agent filter dropdown in toolbar, checkbox column for bulk selection, Groups column (max 2 chips + "+N"), Agent column ("Shared" badge or agent name chips), bulk actions bar, contact detail drawer shows groups and agent assignments.
- **Campaign Creation** (`src/app/(dashboard)/campaigns/new/page.tsx`) — Step 3 (Select Contacts) now shows Group and Agent filter dropdowns above the contact list so users can pre-filter by group or agent assignment.

### Fixed — Contacts: Tag and DNC Filters

- `listContacts` in `contact-service.ts` previously ignored `tag` and `doNotCall` params passed from the API route. Both filters are now correctly applied (`tags: { has: tag }` and `doNotCall: boolean`).

### Fixed — Phase 0: Prisma Schema Mismatch

- **DB schema synced** — Ran `npx prisma db push` to align the database with `prisma/schema.prisma`. Columns `backchannel`, `voiceId`, `evaluationCriteria`, `dataCollection`, `interruptionSensitivity`, `ambientSound` on `Agent` and `folderName`, `folderElevenLabsId`, `syncStatus`, `syncError` on `KnowledgeBaseDocument` now exist in the database, resolving P2022 errors on the agents page.

### Added — Phase 3.1-3.4: Per-Agent Knowledge Base (Backend)

- **Schema** (`prisma/schema.prisma`) — Added `agentId String?` and `agent Agent? @relation(...)` to `KnowledgeBaseDocument` model with `@@index([agentId])`. Added `knowledgeBaseDocuments KnowledgeBaseDocument[]` reverse relation to `Agent` model. Applied via `npx prisma db push`.
- **KB service** (`src/lib/services/knowledge-base-service.ts`) — `listDocuments(userId, agentId?)` now accepts optional `agentId` filter. `addTextDocument`, `addUrlDocument`, `addFileDocument` each accept optional `agentId` and pass it to `prisma.create()`.
- **Agent service** (`src/lib/services/agent-service.ts`) — `createAgent()` and `syncAgent()` now scope KB doc queries to `agentId: agent.id` instead of all user docs.
- **KB API** (`src/app/api/knowledge-base/route.ts`) — GET accepts `?agentId=X` query param; POST accepts optional `agentId` in request body.
- **Agent KB API** (`src/app/api/agents/[id]/knowledge-base/route.ts`) — New GET endpoint returning KB documents scoped to a specific agent.

### Changed — Phase 5: Settings Simplification

- **Settings API** (`src/app/api/settings/route.ts`) — Replaced named provider objects (ElevenLabs, Ultravox, VAPI, Anthropic, Twilio) with generic `integrations` object containing `voiceEngine`, `aiModel`, and `telephony` keys with just a `connected` boolean each.
- **Settings page** (`src/app/(dashboard)/settings/page.tsx`) — Replaced 5 named provider cards with 3 generic integration cards: "Voice Engine", "AI Model", "Telephony". Removed "Environment" section that named providers. Merged "Appearance" (theme toggle) and "Notifications" sections from the former account page.
- **Account redirect** (`src/app/(dashboard)/account/page.tsx`) — `/account` now server-redirects to `/settings`.

### Changed — Phase 4: Agent Pages — Prompt-First UX Overhaul

#### 4.1 Agent Creation Form (`src/app/(dashboard)/agents/new/page.tsx`)
- Reordered manual form sections: **Mode toggle → Identity → System Prompt → First Message → Voice & Style → Knowledge Base → Advanced**.
- **System Prompt** is now the most prominent section: highlighted with a thicker purple border (`2px solid`) and outer glow, `min-height: 200px`, bold heading, and a "Required" pill badge.
- **Identity** section now lays Name and Description side-by-side in a 2-column grid.
- **Voice & Style** section merges the former "Voice & Language" and "Advanced Settings" and "Voice Behavior" sections into one card: voice picker (from `VOICE_OPTIONS`), language, temperature slider, max duration, interruption sensitivity, backchannel toggle, and ambient sound.
- **Knowledge Base** section replaced the old toggle + KB count card with a placeholder note ("Documents can be added from the agent detail page after creation") plus a simple `useKnowledgeBase` toggle — no longer fetches KB count here.
- **Advanced** section (Evaluation Criteria + Data Collection) is now a collapsible disclosure collapsed by default, using `advancedOpen` state and a `ChevronDown` icon. Added `ChevronDown` to lucide-react imports.
- Removed "ElevenLabs ConvAI Features" heading (was absent already); no "Powered by" text anywhere.

#### 4.2 Agent Detail Page (`src/app/(dashboard)/agents/[id]/page.tsx`)
- **System Prompt hero section** inserted as the first content block (before the Config card): prominent card with 2px purple border + glow, `min-height: 150px`, `max-height: 320px` overflow scroll, `text-xs font-mono` at full foreground color.
- The old inline system prompt display inside the Config card was removed (no longer duplicated).
- Added `BarChart2` to lucide-react imports.
- Added **`['agent-campaigns', id]`** React Query fetching `/api/campaigns?agentId=${id}`, extracting `campaignsData.campaigns`.
- New **Campaigns section** placed after Knowledge Base, before Agent Tools:
  - Header with BarChart2 icon, campaign count badge, and "New Campaign" button linking to `/campaigns/new?agentId=${id}`.
  - Per-campaign rows showing name, status badge (color-coded), and a progress bar (`calls / contacts` count).
  - Empty state with "No campaigns yet" text and a "Create Campaign" gradient button.

#### 4.3 Agent List Page (`src/app/(dashboard)/agents/page.tsx`)
- System prompt preview: increased from `text-[11px] line-clamp-2` to **`text-xs line-clamp-3`**.
- Added **campaign count stat** in the stats row (shows only when `agent._count?.campaigns != null`) with a BarChart2 icon.
- Added `BarChart2` to lucide-react imports.

#### API / Services
- **`src/lib/services/agent-service.ts`** — `listAgents` now includes `campaigns: true` in `_count.select` (was only `calls`).
- **`src/lib/services/campaign-service.ts`** — `listCampaigns` accepts optional `agentId` param and adds `{ agentId }` to the Prisma `where` clause when provided.
- **`src/app/api/campaigns/route.ts`** — Reads `agentId` from `searchParams` and passes it to `listCampaigns`.

### Changed — Phase 3.5–3.6: KB Agent Filter + Agent Detail KB Section

- **Knowledge base page** (`src/app/(dashboard)/knowledge-base/page.tsx`) — Added per-agent filtering and agent assignment to the global KB document page.
  - Added `agentFilter` state (`'all' | 'unassigned' | <agentId>`). Added `['agents-list']` React Query (fetches `/api/agents`, `staleTime: 60000`) to populate filter options.
  - Added an **agent filter dropdown** in the page header (alongside the title) with options: "All Documents", "Unassigned", and one option per agent. When `agentFilter` is a specific agent ID, appends `?agentId=${agentFilter}` to the KB fetch URL. When `agentFilter === 'unassigned'`, fetches all docs then filters client-side by `!doc.agentId`.
  - Query key is now `['knowledge-base', agentFilter]` so switching filters triggers a fresh fetch.
  - Extended `KBDoc` type to include `agentId?: string | null`.
  - Added **"Assign to Agent" dropdown** inside the Add Document form (all three tab types). Optional — defaults to none/global. Passes `agentId` in the JSON body or as a FormData field when set.
  - Added **agent badge** on each document row: when `doc.agentId` is set, looks up the agent name from the agents list and renders a small purple badge with a Bot icon next to the doc name.

- **Agent detail page** (`src/app/(dashboard)/agents/[id]/page.tsx`) — Replaced the `useKnowledgeBase` boolean toggle section with a full inline KB document management section.
  - Added `['agent-kb', id]` React Query fetching `/api/agents/${id}/knowledge-base` (returns a flat array). Added `KBDoc` type for the response shape.
  - Added `createDocMutation` (POST to `/api/knowledge-base` with `{ agentId: id, type, name, content/url }`) and `deleteDocMutation` (DELETE to `/api/knowledge-base/${docId}`), both invalidating `['agent-kb', id]` on success.
  - Added KB form state: `kbFormOpen`, `kbActiveTab` (TEXT/URL), `kbTextForm`, `kbUrlForm`, `kbError`.
  - New **Knowledge Base section** placed after the Config card and before the Custom Tools section:
    - Header row with BookOpen icon, "Knowledge Base" title, doc count badge, and "Add Document" / "Close" toggle button.
    - Inline add form (toggled) with TEXT/URL tab switcher, name + content/URL fields, error display, and a gradient submit button.
    - Document list showing icon, name, type badge, date, and a delete button per row.
    - Empty state when no documents are assigned.
  - Removed the old `useKnowledgeBase` toggle switch card (the section that showed the boolean toggle and "Manage documents" link).
  - Added `DOC_TYPE_ICONS` / `DOC_TYPE_LABELS` maps. Added `FileText`, `Type`, and `Link as LinkIcon` to the lucide-react imports.

### Changed — Phase 2: Analytics Page — Dashboard KPI Merge

- **Analytics page** (`src/app/(dashboard)/analytics/page.tsx`) — Merged dashboard KPIs into the analytics page, which now serves as the single home page (replacing the old `/dashboard` stub).
  - Added two new React Query hooks: `['dashboard-stats', datePreset]` fetching `/api/dashboard/stats?period=X` and `['dashboard-chart', datePreset]` fetching `/api/dashboard/chart?period=X`.
  - Added a **Dashboard KPI row** (4 `StatsCard` components) placed immediately after the date selector showing Total Calls, Successful Calls, Avg Duration, and Total Cost for the selected period, each with period-over-period trend badges sourced from `period.trends.*` on the stats API response.
  - Added a **`ConversationChart`** component (imported from `src/components/dashboard/ConversationChart.tsx`) showing latest-vs-previous-period call volume area comparison, using `dataKey="total"` / `previousKey="previousTotal"` from the chart API.
  - Added a **`RecentActivity`** component (imported from `src/components/dashboard/RecentActivity.tsx`) at the bottom of the page, fed `recentCalls` from the dashboard stats API.
  - Removed unused `Calendar` import from lucide-react.
  - All existing 6 analytics KPI cards and all charts/tables are preserved unchanged.

### Changed — Phase 1.6-1.9: Provider Name Removal

- **types.ts** (`src/lib/providers/types.ts`) — Added `VOICE_OPTIONS` export (mapped from `PROVIDER_VOICES.ELEVENLABS`) for generic voice list consumption without importing provider-specific identifiers.
- **layout.tsx** (`src/app/layout.tsx`) — Metadata description no longer mentions "Ultravox, ElevenLabs, and VAPI"; changed to "AI-powered outbound voice campaign management platform".
- **Landing page** (`src/app/page.tsx`) — Removed `providers` array and the "Integrates with" trust bar section. Hero badge changed from "Powered by Ultravox · ElevenLabs · VAPI" to "Powered by Advanced AI". Feature card description no longer names specific AI providers. Removed unused `Globe` import.
- **Agents list page** (`src/app/(dashboard)/agents/page.tsx`) — Removed `PROVIDER_META` import. Removed `provider`/`providerMeta` variables inside agent map. Removed provider badge. Replaced dynamic provider colors with fixed generic purple (`oklch(0.49 0.263 281)`). Sync badge now shows "Deployed"/"Draft" instead of "Synced"/"Not synced". Empty state no longer mentions ElevenLabs.
- **Agent detail page** (`src/app/(dashboard)/agents/[id]/page.tsx`) — Removed `PROVIDER_META` import, `provider`/`meta` variables, and provider badge in header. "ElevenLabs Sync Status" section renamed to "Agent Status"; status text shows "Deployed"/"Not deployed"; button label changed to "Deploy Agent" / "Re-sync". KB description changed from "ElevenLabs config" to "agent config".
- **New agent page** (`src/app/(dashboard)/agents/new/page.tsx`) — Import changed to `VOICE_OPTIONS` from `PROVIDER_VOICES, PROVIDER_META`. Removed `provider`, `voices`, `providerMeta` variables. Voice select uses `VOICE_OPTIONS` directly. Removed "Powered by {providerMeta.label}" subtitle. Section comment renamed "ElevenLabs ConvAI Features" → "Advanced Features".
- **Agent test page** (`src/app/(dashboard)/agents/[id]/test/page.tsx`) — Removed `PROVIDER_META` import and `provider`/`meta` variables. All `meta.color`/`meta.bg`/`meta.label` references replaced with fixed generic accent (`oklch(0.49 0.263 281)`). Provider badge shows "AI Agent". Status text and live bar no longer show provider names. Test Setup table removed "Provider" row. VAPI-specific key warning removed.
- **Knowledge base page** (`src/app/(dashboard)/knowledge-base/page.tsx`) — Error message changed from "ElevenLabs sync failed. Check your API key or try again." to "Sync failed. Check your API key or try again."
- **Analytics page** (`src/app/(dashboard)/analytics/page.tsx`) — Removed "Provider" column from Agent Comparison table header and body. Updated `exportAgents` CSV function accordingly. Fixed `colSpan` from 7 to 6.
- **Campaign detail page** (`src/app/(dashboard)/campaigns/[id]/page.tsx`) — Comment `// Auto-sync: poll ElevenLabs every 30s` changed to `// Auto-sync: poll provider every 30s`.

### Changed — Phase 1.1-1.5: UX Overhaul — Sidebar, Header, Navigation

- **Sidebar redesigned** (`src/components/layout/Sidebar.tsx`) — Replaced 10-item nav with 5 focused items: Analytics, Conversations, Knowledge Base, Your Agents, Settings. Removed the bottom "Providers Active" status card. Active check for `/analytics` also matches `/dashboard` for redirect compatibility.
- **Header updated** (`src/components/layout/Header.tsx`) — Removed `/dashboard`, `/workflows`, `/live` page meta entries. Added `/conversations` meta. Updated `/agents` subtitle to "Your configured AI agents". "View all activity" link now points to `/conversations`. UserMenu "Account" click now navigates to `/settings`.
- **Conversations page created** (`src/app/(dashboard)/conversations/page.tsx`) — Full-featured call history page (copied from former calls page) with updated function name `ConversationsPage`, "conversations" count label, "Start a campaign to generate conversations." empty state, and CSV export filename `conversations-`.
- **Dashboard redirect** (`src/app/(dashboard)/dashboard/page.tsx`) — `/dashboard` now server-redirects to `/analytics`.
- **Calls redirect** (`src/app/(dashboard)/calls/page.tsx`) — `/calls` now server-redirects to `/conversations`.

### Added — Phase 7: Account & Settings

- **Settings page** (`/settings`) — API key management with masked display and show/hide toggle for ElevenLabs, Ultravox, VAPI, Anthropic, and Twilio. Webhook configuration display with event documentation. Usage dashboard showing total calls, minutes, cost, agents, campaigns, and contacts. Environment info section. (`src/app/(dashboard)/settings/page.tsx`, `src/app/api/settings/route.ts`)
- **Account page** (`/account`) — User profile editor with name, email, timezone. Theme selector (light/dark/system) with visual previews. Notification preferences with toggle switches for campaign completion, call failures, daily digest, and weekly reports. Security section placeholder. (`src/app/(dashboard)/account/page.tsx`)
- **Settings API** (`GET /api/settings`) — Returns provider configuration status (masked keys), webhook config, and usage aggregates from the database. (`src/app/api/settings/route.ts`)

### Added — Phase 8: Real-time & Polish

- **Live Monitor page** (`/live`) — Real-time call monitoring with 3-second auto-refresh polling. Shows active calls with elapsed time, running campaigns with progress bars, queued contacts count, and a recent calls feed (last 5 minutes). Status badges with live-dot animations for in-progress calls. (`src/app/(dashboard)/live/page.tsx`, `src/app/api/live/route.ts`)
- **Notification dropdown** — Bell icon in header now opens a dropdown showing the 5 most recent call events with status icons (completed/failed/no answer), contact names, agent info, and timestamps. Links to full call history. (`src/components/layout/Header.tsx`)
- **User menu enhanced** — Added Settings link to the user avatar dropdown menu. (`src/components/layout/Header.tsx`)

### Changed — Dashboard Enhanced (chat-dash.com style)

- **Period comparison** — Dashboard now supports date range selection (Today, 7D, 30D, 90D) with a tab-style period selector. All KPI cards and charts update based on selected period. (`src/app/(dashboard)/dashboard/page.tsx`)
- **Trend percentages** — KPI cards show period-over-period trend badges with up/down arrows and color coding (green for positive, red for negative). Compares current period against the previous equivalent period. (`src/app/(dashboard)/dashboard/page.tsx`)
- **"Latest vs Previous" comparison charts** — New `ConversationChart` component renders area charts with solid line for current period and dashed line for previous period, matching chat-dash.com's comparison visualization. Two charts: Call Volume and Successful Calls. (`src/components/dashboard/ConversationChart.tsx`)
- **Updated timestamp with refresh** — Dashboard shows "Updated [time]" with a manual refresh button, matching chat-dash.com. (`src/app/(dashboard)/dashboard/page.tsx`)
- **Analytics service period comparison** — `getStats()` and `getChartData()` now accept a `period` parameter and return comparison data (current vs previous period metrics and trend percentages). (`src/lib/services/analytics-service.ts`)
- **Dashboard API routes** — `/api/dashboard/stats` and `/api/dashboard/chart` now accept `?period=7d` query parameter. (`src/app/api/dashboard/stats/route.ts`, `src/app/api/dashboard/chart/route.ts`)

### Fixed

- **TypeScript error in `updateCallMetadata`** — Fixed type error where `Record<string, unknown>` was not assignable to Prisma's `NullableJsonNullValueInput`. (`src/lib/services/call-service.ts`)

### Fixed — Agent not answering from knowledge base

- **Auto-inject KB instruction into system prompt** — when an agent has `useKnowledgeBase: true` and KB documents are linked, a standard knowledge base consultation instruction is automatically appended to the system prompt before it is sent to ElevenLabs (at create and sync time). The stored system prompt is unchanged — the instruction is injected only at the provider call level. Agents that already mention "knowledge base" in their prompt are not affected (deduplication check). (`src/lib/services/agent-service.ts`)

### Fixed — "Calling..." badge stuck after call ends

- **Periodic auto-sync added** — the campaign detail page now triggers an ElevenLabs status sync every 30 seconds while the campaign is RUNNING, so call statuses update even when the webhook doesn't fire. (`src/app/(dashboard)/campaigns/[id]/page.tsx`)
- **Immediate sync on page load** — navigating to an already-running campaign now triggers an instant sync instead of waiting for the user to click Sync manually. (`src/app/(dashboard)/campaigns/[id]/page.tsx`)
- **Live-status badges refresh immediately after sync** — previously, after clicking Sync, badges could take up to 10 seconds to update; now they refresh as soon as the sync completes. (`src/app/(dashboard)/campaigns/[id]/page.tsx`)

### Fixed — PDF and file uploads to Knowledge Base

- **Blob MIME type now set from file extension** — `uploadKBFile` in both `elevenlabs.ts` and `elevenlabs-mcp.ts` previously created a `Blob` without a `type`, causing ElevenLabs to receive an unknown Content-Type and reject the upload with 400 "invalid_file_type". The fix infers the correct MIME type from the file extension (pdf → `application/pdf`, docx → `application/vnd...docx`, etc.) and passes it to the Blob constructor. (`src/lib/providers/elevenlabs.ts`, `src/lib/providers/elevenlabs-mcp.ts`)

### Changed — KB toggle in AI generation step

- **AI agent generation now accepts a `useKnowledgeBase` flag** — when enabled, the generated `systemPrompt` is tailored to instruct the agent to consult the knowledge base for specific information. (`src/lib/services/agent-service.ts`, `src/app/api/agents/generate/route.ts`)
- **Added KB toggle to the AI generation step in `/agents/new`** — users can enable "Tailor for Knowledge Base" before clicking Generate; shows synced doc count or a link to add documents. State is preserved when AI generation switches to manual mode. (`src/app/(dashboard)/agents/new/page.tsx`)

### Added — Knowledge base selection during agent creation

- **`useKnowledgeBase` accepted at agent creation** — `POST /api/agents` Zod schema now includes `useKnowledgeBase: z.boolean().optional().default(false)`. (`src/app/api/agents/route.ts`)
- **KB docs included in initial ElevenLabs agent create** — `createAgent()` now fetches synced KB documents when `useKnowledgeBase=true` and passes them as `knowledge_base` to `provider.createAgent()`, mirroring the logic in `syncAgent()`. (`src/lib/services/agent-service.ts`)
- **Knowledge Base section on agent creation form** — `/agents/new` manual mode now shows a "Knowledge Base" card with a toggle. When enabled, displays the count of synced documents ("N documents will be included") or a link to `/knowledge-base` if none are synced yet. (`src/app/(dashboard)/agents/new/page.tsx`)

### Fixed — KB upload 404 errors (ElevenLabs API path change)

- **Removed `/documents/` prefix from all Knowledge Base endpoints** — ElevenLabs changed their API paths. Updated `uploadKBText`, `uploadKBUrl`, `uploadKBFile`, and `deleteKBDocument` in both `elevenlabs.ts` and `elevenlabs-mcp.ts` to use the new paths (`/convai/knowledge-base/text`, `/convai/knowledge-base/url`, `/convai/knowledge-base/file`, `/convai/knowledge-base/{id}`). (`src/lib/providers/elevenlabs.ts`, `src/lib/providers/elevenlabs-mcp.ts`)
- **Fixed response field `document_id` → `id`** — ElevenLabs now returns `id` instead of `document_id` in upload responses. All providers updated accordingly. MCP response parsing now checks `data.id ?? data.document_id` for backwards compatibility. (`src/lib/providers/elevenlabs.ts`, `src/lib/providers/elevenlabs-mcp.ts`)

### Added — ElevenLabs Knowledge Base folder support

- **Folder assignment for KB documents** — Documents can now be assigned to a named folder when uploading. A new `createKBFolder(name)` method on both providers calls `POST /convai/knowledge-base/folder` to create the folder in ElevenLabs and returns the folder ID. All three upload methods (`uploadKBText`, `uploadKBUrl`, `uploadKBFile`) accept an optional `parentFolderId` parameter. (`src/lib/providers/elevenlabs.ts`, `src/lib/providers/elevenlabs-mcp.ts`)
- **`folderName` and `folderElevenLabsId` fields on `KnowledgeBaseDocument`** — Two new optional fields stored in the DB. `folderName` is the user-visible label; `folderElevenLabsId` is the ID returned by ElevenLabs and reused for subsequent uploads to the same folder. Migration: `20260321154924_add_kb_folder`. (`prisma/schema.prisma`)
- **`getOrCreateFolder` helper in KB service** — Looks up an existing ElevenLabs folder ID for a given user+folderName (from existing DB records) before creating a new one, preventing duplicate folder creation. (`src/lib/services/knowledge-base-service.ts`)
- **Folder threaded through all add functions and retry** — `addTextDocument`, `addUrlDocument`, `addFileDocument` accept an optional `folderName` parameter and pass the resolved folder ID to the provider. `retrySyncDocument` re-uses the stored `folderElevenLabsId` so retried uploads land in the same folder. (`src/lib/services/knowledge-base-service.ts`)
- **API route accepts `folderName`** — `POST /api/knowledge-base` now extracts `folderName` from both JSON body and multipart FormData and passes it to service functions. (`src/app/api/knowledge-base/route.ts`)
- **Folder input in KB upload form** — Each tab (TEXT, URL, FILE) in the Knowledge Base page now has an optional "Folder (optional)" text input. Folder name is included in the request when provided. Documents with a folder name show a small folder badge next to the document name in the list. (`src/app/(dashboard)/knowledge-base/page.tsx`)

### Fixed — syncAgent 404 when ElevenLabs agent no longer exists

- **Stale `elevenLabsAgentId` no longer causes sync to fail** — `syncAgent` in `agent-service.ts` now catches 404/Not Found errors from `provider.updateAgent`. On a 404, it clears the stale `elevenLabsAgentId` from the database and falls through to the `createAgent` branch, re-creating the agent on ElevenLabs instead of surfacing an error to the user. (`src/lib/services/agent-service.ts`)

### Changed — Route KB ops through ElevenLabs MCP provider

- **KB uploads/deletes now route through MCP provider** — `knowledge-base-service.ts` now imports `elevenLabsMcpProvider` instead of the plain REST `elevenLabsProvider`. When `USE_ELEVENLABS_MCP=true`, text and URL uploads attempt the MCP tools (`add_knowledge_base_document_from_text`, `add_knowledge_base_document_from_url`) before falling back to REST. File uploads always use REST (binary data can't be JSON-serialised for MCP). Deletes attempt MCP `delete_knowledge_base_document` then fall back to REST. (`src/lib/services/knowledge-base-service.ts`, `src/lib/providers/elevenlabs-mcp.ts`)
- **Fix `updateAgent` in MCP provider silently dropping KB, tools, and webhook** — `ElevenLabsMcpProvider.updateAgent` now includes `knowledge_base` (in `conversation_config.agent`), `tools`, and `platform_settings.webhook` — matching the REST provider's behaviour. Agents synced with `USE_ELEVENLABS_MCP=true` will now have their knowledge base and webhook correctly set in ElevenLabs. (`src/lib/providers/elevenlabs-mcp.ts`)
- **Add `getWebhookUrl` helper to MCP provider** — Mirrors the helper in `elevenlabs.ts`; used by the fixed `updateAgent`. (`src/lib/providers/elevenlabs-mcp.ts`)

### Fixed — Knowledge Base sync error visibility

- **Human-readable ElevenLabs errors** — `elFetch` and `uploadKBFile` in `elevenlabs.ts` now parse the JSON error body returned by ElevenLabs and extract `detail` (string or object) instead of throwing the raw JSON string. E.g. `{"detail":"The URL could not be scraped."}` becomes `"The URL could not be scraped."`. A new `parseElError` helper handles all cases with a safe fallback. (`src/lib/providers/elevenlabs.ts`)
- **Error text no longer clipped in Knowledge Base list** — The doc list row was `flex items-center`, which prevented the row from growing when `SyncBadge` expanded with error text; the error paragraph was hidden by the outer `overflow-hidden` wrapper. Changed to `flex items-start` with `mt-0.5` on the icon and right-side buttons to keep visual alignment. Error text uses `text-xs break-words` (up from `text-[10px]`) for readability. A fallback message is shown when `syncError` is null. (`src/app/(dashboard)/knowledge-base/page.tsx`)

### Fixed — Knowledge Base sync status and retry

- **KB documents no longer stuck on "Pending"** — `addTextDocument`, `addUrlDocument`, and `addFileDocument` in `knowledge-base-service.ts` previously swallowed ElevenLabs upload errors and returned the original record with `elevenLabsDocId: null`. They now persist `syncStatus: 'FAILED'` and `syncError` on failure, then re-throw so the API route can surface the error. On success, `syncStatus: 'SYNCED'` is written alongside the `elevenLabsDocId`. (`src/lib/services/knowledge-base-service.ts`)
- **New `syncStatus` / `syncError` fields on `KnowledgeBaseDocument`** — Prisma schema extended with `syncStatus String @default("PENDING")` and `syncError String?`. Migration: `20260321134743_kb_sync_status`. (`prisma/schema.prisma`, `prisma/migrations/20260321134743_kb_sync_status/`)
- **`POST /api/knowledge-base/[id]` retry endpoint** — Calls `retrySyncDocument(userId, id)` which resets status to `PENDING`, re-runs the appropriate ElevenLabs upload, then updates the record to `SYNCED` or `FAILED`. File re-upload returns a descriptive error (delete and re-add required). (`src/app/api/knowledge-base/[id]/route.ts`, `src/lib/services/knowledge-base-service.ts`)
- **`POST /api/knowledge-base` returns HTTP 207 on partial failure** — Document is saved to the DB even when ElevenLabs upload fails; the response includes `{ document, syncError }` so the UI can display the record with its `FAILED` status. (`src/app/api/knowledge-base/route.ts`)
- **3-state sync badges + retry button in Knowledge Base UI** — Replaced binary Synced/Pending badge with `SYNCED` (green CheckCircle), `FAILED` (red XCircle with error tooltip), and `PENDING` (grey Clock). `FAILED` and `PENDING` docs show a `RefreshCw` retry button that calls the new sync endpoint with a `Loader2` spinner while in-flight. (`src/app/(dashboard)/knowledge-base/page.tsx`)
- **Sync error message shown as visible text** — The `syncError` string is now rendered as a small red paragraph directly below the "Sync Failed" badge instead of only being accessible via a hover tooltip. Users immediately see the ElevenLabs error (e.g. "ElevenLabs API 401: Unauthorized") without needing to hover. (`src/app/(dashboard)/knowledge-base/page.tsx`)

### Fixed — TypeScript compilation errors

- **Zod v4 `z.record` requires two arguments** — Updated `toolParametersSchema` in `agent-service.ts` to use `z.record(z.string(), z.unknown())` instead of `z.record(z.unknown())`. (`src/lib/services/agent-service.ts`)
- **`Prisma.InputJsonValue` cast for `parameters` in `updateAgentTool`** — Destructured `parameters` from `data` before spreading into the Prisma update call to correctly cast to `InputJsonValue`. (`src/lib/services/agent-service.ts`)
- **`Buffer<ArrayBufferLike>` not assignable to `BlobPart`** — Fixed `uploadKBFile` by extracting the underlying `ArrayBuffer` from the Node.js `Buffer` before passing to `new Blob([...])`. (`src/lib/providers/elevenlabs.ts`)
- **`unknown` not assignable to `ReactNode`** — Fixed short-circuit render expressions that returned `unknown` by adding `!!` prefix to boolean-coerce the condition. (`src/app/(dashboard)/agents/[id]/page.tsx`, `src/app/(dashboard)/campaigns/[id]/page.tsx`)

### Added — Sprint 1: Call Recording + Real-time Status UI

- **Call recording playback and download** — Completed calls with `has_audio = true` from ElevenLabs now set `recordingAvailable = true` on the `Call` record. A new proxy endpoint `GET /api/calls/[id]/recording` fetches the audio stream from ElevenLabs and forwards it with `Accept-Ranges: bytes` for browser seeking. The `TranscriptModal` shows an `<audio controls>` player and download link when `recordingAvailable` is true. (`prisma/schema.prisma`, `src/lib/providers/elevenlabs.ts`, `src/lib/services/campaign-sync-service.ts`, `src/lib/services/webhook-service.ts`, `src/app/api/calls/[id]/recording/route.ts`, `src/components/calls/TranscriptModal.tsx`)
- **Live-status API endpoint** — New lightweight `GET /api/campaigns/[id]/live-status` returns `{ campaignStatus, contacts[] }` with per-contact status using a minimal DB query (no heavy aggregations). (`src/app/api/campaigns/[id]/live-status/route.ts`)
- **Real-time animated contact badges** — Campaign detail page now polls `/live-status` every 10s while `RUNNING`, auto-stops on terminal statuses, and clears interval on unmount. `CALLING` contacts show a blue `animate-pulse` dot. The heavy `syncMutation` auto-poll is removed; a manual Sync button remains for on-demand full sync. (`src/app/(dashboard)/campaigns/[id]/page.tsx`)

### Added — Sprint 2: Shared Knowledge Base

- **Knowledge Base documents** — New `KnowledgeBaseDocument` model and `KBDocType` enum (TEXT/FILE/URL). Documents are uploaded to ElevenLabs once; their `elevenLabsDocId` is stored in the DB. When `useKnowledgeBase = true` on an agent, `syncAgent()` includes all synced doc IDs in the ElevenLabs agent config. (`prisma/schema.prisma`, `src/lib/providers/elevenlabs.ts`, `src/lib/services/knowledge-base-service.ts`, `src/lib/services/agent-service.ts`)
- **Knowledge Base API** — `GET/POST /api/knowledge-base` (list + create text/URL/file) and `DELETE /api/knowledge-base/[id]`. (`src/app/api/knowledge-base/route.ts`, `src/app/api/knowledge-base/[id]/route.ts`)
- **Knowledge Base management page** — New `/knowledge-base` page with tabs for Text, URL, and File uploads; document list with sync status badges and delete buttons. (`src/app/(dashboard)/knowledge-base/page.tsx`, `src/components/layout/Sidebar.tsx`)
- **Knowledge Base toggle on agent page** — Agent detail page includes a toggle to enable `useKnowledgeBase` with a link to the KB management page. (`src/app/(dashboard)/agents/[id]/page.tsx`)
- **`AgentConfig` extended** — Added `knowledge_base` and `tools` arrays to the `AgentConfig` interface. (`src/lib/providers/types.ts`)

### Added — Sprint 3: Conversation Webhooks

- **ElevenLabs webhook endpoint** — `POST /api/webhooks/elevenlabs` verifies HMAC-SHA256 signatures (header `ElevenLabs-Signature: t=<ts>,v0=<hex>`, secret from `ELEVENLABS_WEBHOOK_SECRET`), normalizes the payload, and calls `applyCallOutcome`. (`src/app/api/webhooks/elevenlabs/route.ts`)
- **Idempotency guard in `applyCallOutcome`** — Terminal-status outcomes (`COMPLETED`/`FAILED`/`NO_ANSWER`) are skipped if the call is already in a terminal state. Prevents double-incrementing campaign stats when both webhook and polling fire. (`src/lib/services/webhook-service.ts`)
- **Webhook URL in agent ElevenLabs config** — `createAgent()` and `updateAgent()` in the ElevenLabs provider include `platform_settings.webhook.url` when `APP_URL` or `NEXTAUTH_URL` is set. (`src/lib/providers/elevenlabs.ts`)

### Added — Sprint 4: Custom Agent Tools

- **`AgentTool` model** — Stores tool name, description, JSON Schema parameters, webhook URL, and active status per agent. (`prisma/schema.prisma`)
- **SSRF-safe URL validator** — Shared util rejects `http://`, private/loopback IPs (RFC 1918, 127/8, 169.254, etc.), and reserved hostnames before saving webhook URLs. (`src/lib/utils/validate-webhook-url.ts`)
- **Tool CRUD API** — `GET/POST /api/agents/[id]/tools` and `PATCH/DELETE /api/agents/[id]/tools/[toolId]`. URL and parameters validated on every write. (`src/app/api/agents/[id]/tools/route.ts`, `src/app/api/agents/[id]/tools/[toolId]/route.ts`)
- **Tools included in `syncAgent()`** — Active tools are pushed to ElevenLabs agent config on sync. (`src/lib/services/agent-service.ts`)
- **Tools section on agent page** — Collapsible form to add tools with name, description, webhook URL, and JSON Schema parameters; list shows toggle (active/inactive) and delete per tool. (`src/app/(dashboard)/agents/[id]/page.tsx`)

### Fixed
- **Delete contact FK error** — Deleting a contact with call history no longer fails with `Call_contactId_fkey` constraint error. `deleteContact` now deletes associated `Call` records before removing the contact. (`src/lib/services/contact-service.ts`)

### Added
- **AI call summaries** — New `summary-service.ts` auto-generates 2-4 sentence summaries for completed calls using Anthropic API (claude-haiku-4-5). Summaries are generated fire-and-forget after call completion in both sync and webhook flows. (`src/lib/services/summary-service.ts`, `src/lib/services/campaign-sync-service.ts`, `src/lib/services/webhook-service.ts`)
- **Campaign insights** — New `generateCampaignSummary` function aggregates individual call summaries into a campaign-level overview (3-5 sentences). Exposed via `GET /api/campaigns/[id]/summary`. (`src/lib/services/summary-service.ts`, `src/app/api/campaigns/[id]/summary/route.ts`)
- **Campaign Insights card** — Campaign detail page shows an AI-generated campaign overview when 2+ calls have summaries, with a Refresh button. (`src/app/(dashboard)/campaigns/[id]/page.tsx`)
- **Clickable call rows with TranscriptModal** — Call history rows on campaign detail page are now clickable, opening the existing `TranscriptModal` to view transcript + summary. A `FileText` icon indicates calls with transcripts. (`src/app/(dashboard)/campaigns/[id]/page.tsx`)

### Added
- **Polling-based call sync for ElevenLabs** — New `campaign-sync-service.ts` polls ElevenLabs via `provider.getCall()` to update call statuses (COMPLETED/FAILED/IN_PROGRESS) since ElevenLabs doesn't push webhook events. Stale INITIATED calls (>10 min) are auto-timed out. Uses in-memory locking to prevent concurrent syncs. (`src/lib/services/campaign-sync-service.ts`)
- **Batch continuation** — Campaigns now automatically start the next batch of calls when the current batch finishes. `checkCampaignCompletion` detects remaining PENDING contacts and calls `startNextBatch`. (`src/lib/services/webhook-service.ts`, `src/lib/services/campaign-service.ts`)
- **Campaign cancel** — New `cancelCampaign()` function marks all PENDING/CALLING contacts as SKIPPED and sets campaign to CANCELLED. API route at `POST /api/campaigns/[id]/cancel`. (`src/lib/services/campaign-service.ts`, `src/app/api/campaigns/[id]/cancel/route.ts`)
- **Sync API endpoint** — `POST /api/campaigns/[id]/sync` triggers a poll-based sync for a running campaign. (`src/app/api/campaigns/[id]/sync/route.ts`)
- **Auto-sync polling in UI** — Campaign detail page polls sync endpoint every 10s while campaign is RUNNING. First sync fires 5s after starting a campaign. (`src/app/(dashboard)/campaigns/[id]/page.tsx`)
- **Cancel button in UI** — Destructive cancel button shown for RUNNING/PAUSED/DRAFT campaigns with confirmation dialog. (`src/app/(dashboard)/campaigns/[id]/page.tsx`)
- **Contact status table** — New section on campaign detail page showing each contact's name, phone, status badge, and attempt count. (`src/app/(dashboard)/campaigns/[id]/page.tsx`)

### Changed
- **Extracted `applyCallOutcome` helper** — Shared function in webhook-service for updating Call, CampaignContact, and campaign aggregate stats. Used by both webhook event processing and polling sync. (`src/lib/services/webhook-service.ts`)
- **Extracted `startNextBatch` from `startCampaign`** — Batch-calling logic is now a standalone exported function, reusable by both `startCampaign` and `checkCampaignCompletion`. (`src/lib/services/campaign-service.ts`)
- **Enhanced `checkCampaignCompletion`** — Now returns a status string ('waiting'/'continued'/'paused'/'completed') and triggers batch continuation for PENDING contacts. (`src/lib/services/webhook-service.ts`)

- **Campaign retry for unresponsive contacts** — Contacts that don't answer or immediately drop calls are now classified as `NO_ANSWER` (short calls <15s or provider signals like busy/timeout/rejected). When all calls finish and retryable NO_ANSWER contacts remain, the campaign auto-pauses instead of completing. Users can click "Retry" to re-call those contacts. A new "No Answer" stat card (orange, PhoneOff icon) and info banner are shown on the campaign detail page. (`prisma/schema.prisma`, `src/lib/services/webhook-service.ts`, `src/lib/services/campaign-service.ts`, `src/app/(dashboard)/campaigns/[id]/page.tsx`)

- **Bidirectional ElevenLabs agent sync** — Agents created/updated/deleted in the dashboard are now automatically synced to ElevenLabs. The `AgentConfig` interface and optional `createAgent`/`updateAgent`/`deleteAgent` lifecycle methods were added to `VoiceProviderService`. Both ElevenLabs providers (MCP + HTTP) implement the full lifecycle. The agent-service layer orchestrates sync on every create, update, and delete. A new `syncAgent` function allows manual re-sync of agents missing their `elevenLabsAgentId`. (`src/lib/providers/types.ts`, `src/lib/providers/elevenlabs.ts`, `src/lib/providers/elevenlabs-mcp.ts`, `src/lib/services/agent-service.ts`)
- **Persistent agents in campaign calls** — Campaign calls now reuse the persistent `elevenLabsAgentId` stored on the agent instead of creating a throwaway ElevenLabs agent for every call. Falls back to throwaway creation when no synced ID exists. (`src/lib/services/campaign-service.ts`)
- **MCP tools: `update_agent`, `delete_agent`, `sync_agent`** — Three new MCP tools for full agent lifecycle management via Claude Code. (`src/mcp-server/tools/agent-tools.ts`)
- **ElevenLabs sync status in dashboard** — Agent list page shows a "Synced"/"Not synced" badge next to the provider label. Agent detail page shows a sync status row with the ElevenLabs agent ID. (`src/app/(dashboard)/agents/page.tsx`, `src/app/(dashboard)/agents/[id]/page.tsx`)
- **ElevenLabs MCP server in `.mcp.json`** — Added `elevenlabs` MCP server entry for direct Claude Code access to ElevenLabs tools. (`.mcp.json`)
- **Seed registers agent with ElevenLabs** — The seed script now creates the Creeto Welcome agent on ElevenLabs and stores the `elevenLabsAgentId` in the database. (`prisma/seed.ts`)

### Changed
- **Clean DB & seed Creeto Welcome agent** — Seed script now hard-deletes stale calls, campaign-contacts, campaigns, and agents (FK-safe order) before re-seeding. Creates a single "Creeto Welcome" agent (ElevenLabs, voice: rachel) with a professional system prompt for greeting inbound prospects and qualifying interest. Prisma config updated to use `npx tsx` as the seed command. (`prisma/seed.ts`, `prisma.config.ts`)
- **ElevenLabs-only provider mode** — Disabled ULTRAVOX, VAPI, and LIVEKIT providers; platform now defaults to ElevenLabs everywhere. Agent creation UI no longer shows a provider picker, default voice changed from `Mark` to `rachel`, provider registry always returns ElevenLabs, test-call endpoint returns informational message (phone-based calling only). Prisma schema default updated with migration. Provider files kept for future re-enablement.

### Fixed
- **Outbound call endpoint returns 405** — The REST provider used `/convai/conversations/outbound` which returns "Method Not Allowed". Changed to the correct `/convai/twilio/outbound-call` endpoint. (`src/lib/providers/elevenlabs.ts`)
- **Agent ElevenLabs sync errors silently swallowed** — `createAgent()` caught provider sync errors with only `console.error`, leaving `elevenLabsAgentId` null with no indication to the user. Now returns `syncStatus: 'failed'` and `syncError` in the response. API route returns HTTP 207 (Multi-Status) when the agent is saved but sync fails. (`src/lib/services/agent-service.ts`, `src/app/api/agents/route.ts`)
- **`firstMessage` not passed to database** — The `createAgent` input type was missing `firstMessage`, so the UI-collected value was silently dropped. Added to the input type. (`src/lib/services/agent-service.ts`)
- **MCP `parseJsonContent` fails on non-JSON responses** — If the ElevenLabs MCP server returns text instead of JSON, `parseJsonContent` returned `{}` silently. Now attempts to extract embedded JSON or agent IDs from text, and logs warnings on parse failure. (`src/lib/providers/elevenlabs-mcp.ts`)
- **MCP package name mismatch** — The hardcoded fallback used `@angelogiacco/elevenlabs-mcp-server` but `.mcp.json` uses `@anthropic-ai/elevenlabs-mcp-server@latest`. Aligned the fallback to match. (`src/lib/mcp/elevenlabs-client.ts`)
- **Contact deletion foreign key constraint error** — Deleting a contact linked to a campaign failed with Prisma error `P2003` (foreign key constraint violated on `CampaignContact_contactId_fkey`). The `deleteContact` function now uses a Prisma transaction to delete related `CampaignContact` records before deleting the contact itself, ensuring both deletions succeed or both roll back. (`src/lib/services/contact-service.ts`)

## [1.0.0] - Initial Release

### Added
- Voice Campaign AI Platform with dashboard
- Campaign management (create, start, pause)
- Agent management with ElevenLabs integration
- Contact management with CSV import
- Analytics API routes
- Platform MCP server with 12 tools for campaigns, agents, analytics
- ElevenLabs MCP adapter with connection pool
- Service layer architecture with thin API route wrappers
