# Meetivox

A video meeting and webinar platform for conversations, shared whiteboards and meeting follow-ups. Meetivox brings live sessions, event registration, recordings, transcription and AI recaps into one workspace.

## Features

- **Meetings:** instant and scheduled rooms, guest admission, microphone and camera controls, screen sharing, room layouts and host spotlight.
- **Whiteboard:** shared drawing, multiple pages, text, images, equations, undo/redo, exports and host-managed editing permissions.
- **Webinars:** public event pages, registration, private invitation links, calendar downloads, attendee chat, Q&A, polls and attendance exports.
- **Recordings:** cloud recording through LiveKit Egress and Backblaze B2, with an optional browser-based local recording flow.
- **Transcription and recaps:** consent-based transcription through Deepgram and summaries through Gemini, with processing states and retry handling.
- **Workspace:** meeting history, recording playback, recaps and activity views behind Clerk authentication.

Cloud recording, transcription, summaries and invitation emails require the corresponding services to be configured.

## Stack

| Area | Technology |
| --- | --- |
| Frontend | Next.js, React, TypeScript, Tailwind CSS and CSS modules |
| Backend | NestJS and TypeScript |
| Authentication | Clerk |
| Database | PostgreSQL hosted on Supabase; Prisma schema and migrations |
| Live audio/video | LiveKit |
| Whiteboard | Excalidraw, MathJax and jsPDF |
| Recording storage | Backblaze B2 through its S3-compatible API |
| Transcription and summaries | Deepgram and Google Gemini |
| Transactional email | Resend |

## Project structure

```text
Meetivox-P/
├── frontend/
│   ├── src/
│   │   ├── app/             Pages, layouts and API proxy routes
│   │   ├── components/      Meeting, webinar, whiteboard and workspace UI
│   │   ├── lib/             API clients and shared application logic
│   │   ├── utils/           Integration helpers
│   │   └── fonts/           Local font assets and notices
│   ├── public/              Branding, editor assets and offline transcription helper
│   └── package.json
├── backend/
│   ├── src/
│   │   ├── auth/            Session verification and access guards
│   │   ├── meetings/        Room admission and collaboration
│   │   ├── webinars/        Events, registration, email and engagement
│   │   ├── recordings/      Egress, storage and database access
│   │   ├── transcription/   Transcript processing
│   │   ├── recaps/          Summary processing and publication
│   │   ├── dashboard/       Workspace activity
│   │   └── common/          Health endpoint
│   ├── prisma/              Schema and versioned migrations
│   └── package.json
└── README.md
```

The frontend and backend are separate npm applications. Each has its own lockfile; there is no root package installation.

## Getting started

### Requirements

- Node.js **22.22 or later within Node 22**, or **Node 24**, and npm.
- Clerk, PostgreSQL and LiveKit configuration for authenticated meeting flows.
- Provider credentials for the optional recording, AI and email features you want to enable.

### Install dependencies

For a fresh checkout, run these commands from the repository root:

```sh
cd backend
npm ci
cd ../frontend
npm ci
```

Reuse existing installations when dependencies have not changed. Keep both lockfiles under version control.

### Configure the environment

Create `frontend/.env.local` and `backend/.env`. Environment files are intentionally excluded from Git. Obtain credentials through your team's secure channel and do not overwrite an existing configuration.

**Frontend — `frontend/.env.local`**

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Browser key for the Clerk application. |
| `CLERK_SECRET_KEY` | Server-side Clerk authentication. |
| `BACKEND_API_URL` | Backend API base URL; locally `http://127.0.0.1:4000/api`. |
| `BACKEND_SERVICE_URL` | Vercel-managed frontend → backend binding. Do not add a value to environment files or the dashboard. |
| `NEXT_PUBLIC_API_URL` | Optional API URL fallback used by some proxy routes. |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Optional Supabase client integration. Core database access runs through the backend. |

**Backend — `backend/.env`**

| Configuration | Variables |
| --- | --- |
| Server | `PORT` (default `4000`), `HOST` (default `127.0.0.1`), `FRONTEND_ORIGIN` (locally `http://localhost:3000`) |
| Clerk | `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY` |
| Database | `DATABASE_URL`, `DATABASE_SSL_CA` (Vercel) or `DATABASE_SSL_CA_FILE` (local file path) |
| LiveKit | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` |
| Recording renderer | `LIVEKIT_RECORDING_TEMPLATE_URL` |
| Backblaze B2 | `B2_BUCKET_NAME`, `B2_ENDPOINT`, `B2_REGION`, `B2_ACCESS_KEY_ID`, `B2_SECRET_ACCESS_KEY` |
| Transcription | `DEEPGRAM_API_KEY`, `TRANSCRIPTION_ENABLED` |
| Summaries | `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_SUMMARIES_ENABLED` |
| Webinars | `WEBINARS_ENABLED`, `WEBINAR_PUBLIC_ORIGIN`, `WEBINAR_TOKEN_KEYS`, `WEBINAR_TOKEN_KEY_ID` |
| Invitation email | `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_DOMAIN_ID`, `RESEND_WEBHOOK_SECRET` |
| Reverse proxy, when applicable | `TRUSTED_PROXY_CIDRS` |

Use the same Clerk application for both services. `WEBINARS_ENABLED=true` enables webinars. Set `TRANSCRIPTION_ENABLED=false` or `AI_SUMMARIES_ENABLED=false` to disable that processing. Set `GEMINI_MODEL` to a model available to your configured project.

`WEBINAR_TOKEN_KEYS` is a JSON map of key IDs to private signing secrets of at least 32 bytes. `WEBINAR_TOKEN_KEY_ID` selects the active key. Preserve existing keys when rotating them so previously issued invitations remain valid.

If the frontend is behind a trusted proxy, its optional `WEBINAR_CLIENT_IP_HEADER` must match a header supplied and overwritten by that proxy.

### Prepare the database

From `backend/`:

```sh
npm run prisma:validate
npm run prisma:generate
npx prisma migrate status
```

For a new database, or a deployment with reviewed pending migrations:

```sh
npx prisma migrate deploy
```

Preserve migration history and existing data. Do not reset or use `db push` against a shared database.

The backend uses parameterized `pg` queries through `RecordingDatabase`; Prisma manages the schema and migrations. Production connections verify certificates. For Supabase's pooler, download the project's CA certificate from Supabase Database Settings and set `DATABASE_SSL_CA` to its PEM contents in Vercel; literal `\\n` line separators are accepted. A local certificate file can instead be configured with `DATABASE_SSL_CA_FILE`. Do not use a local file path in Vercel or disable certificate validation. Remote development without an explicitly verified connection can use the legacy unverified TLS fallback; configure the CA for verification. Prisma CLI connection settings are separate from the runtime helper. See [Supabase SSL configuration](https://supabase.com/docs/guides/database/connecting-to-postgres#ssl).

### Start development

Run each application in a separate terminal, starting from the repository root:

```sh
# Backend
cd backend
npm run dev
```

```sh
# Frontend
cd frontend
npm run dev
```

| Service | Local address |
| --- | --- |
| Website | http://localhost:3000 |
| Workspace | http://localhost:3000/dashboard |
| Backend API | http://localhost:4000/api |
| API health | http://localhost:4000/api/health |

The health endpoint reports process availability. It does not check database or external-provider readiness. Restart the affected service after changing environment settings.

## How the services fit together

Clerk authenticates the user. The Next.js frontend forwards authenticated requests to NestJS, where host, attendee and resource permissions are enforced. The backend stores session data in PostgreSQL and issues room-scoped LiveKit tokens for media access. Whiteboard changes use the application's collaboration service and persistence layer.

Cloud recap processing follows this sequence:

```text
Host consent → recording → recording ready → transcription → summary
```

Ending a meeting alone does not produce a recap. Processing requires a usable recording and configured providers. Webinar hosts control whether a recap is published to attendees.

## Recording, AI and email setup

**Cloud recording:** configure LiveKit Egress and a private B2 bucket. Set `LIVEKIT_RECORDING_TEMPLATE_URL` to the public HTTPS frontend `/recording-renderer` route. Configure the LiveKit webhook to reach the backend `/api/webhooks/livekit` endpoint. Keep recorder URLs and their room tokens out of access logs.

**Local recording:** the host can start recording from the room's More menu. Browser capture permission is required. The selected tab or window supplies video, and subscribed room audio is mixed into the recording. Files remain in that browser profile's IndexedDB; download them before clearing browser data. Signing out does not delete them.

**Transcription and summaries:** configure Deepgram and Gemini on the backend. Processing requires host consent, provider access and sufficient quota. Failed jobs expose their status and retry handling in the workspace.

**Webinar email:** configure an owned, verified Resend sending domain and a matching sender. The API key needs sending access and access to the configured domain's status. Register the backend `/api/webhooks/resend` endpoint for `email.bounced` and `email.complained`, then save its signing secret. `WEBINAR_PUBLIC_ORIGIN` must be a public frontend URL for external attendees.

**Offline transcription:** the downloadable helper requires Python, FFmpeg, whisper.cpp and a local model. It produces TXT and SRT files without uploading the recording:

```sh
python frontend/public/tools/meetivox-transcribe.py recording.webm --model /path/to/model.bin --whisper /path/to/whisper-cli --output /path/to/transcripts
```

Offline transcripts are not automatically imported into AI recaps.

## Build and deployment

Run inside each application folder:

```sh
npm run typecheck
npm run build
npm run start
```

For deployment, set `NODE_ENV=production`, use HTTPS, configure production origins and provide trusted database certificates. Set the backend `HOST=0.0.0.0` when the hosting environment needs an externally reachable bind address. Build the frontend with its intended public environment values.

Run reviewed database migrations before starting the updated backend. Keep the backend process running for queued transcription, recap and email work. Recording-renderer and webhook URLs must be reachable by their providers.

Never expose database passwords, signing keys or provider secrets through `NEXT_PUBLIC_*`. Retain backend authorization checks, keep environment files out of Git and run `npm audit` when reviewing dependency updates.

### Vercel Services

Import this repository with the project Root Directory set to the repository root, not `frontend/`. The root `vercel.json` defines `frontend` (Next.js) and `backend` (NestJS). Dependencies and builds belong to each service; there is no root npm installation.

Public pages and browser `/api/*` requests go to Next.js. Its API handlers retain Clerk session handling, guest cookies, request-origin checks and input validation before calling NestJS. Only `/api/webhooks/livekit` and `/api/webhooks/resend` route directly to NestJS, whose existing signature verification remains required. Other backend routes are reachable through the frontend binding, not directly through public routing. Paths retain their `/api` prefix.

Vercel injects `BACKEND_SERVICE_URL` into the frontend at function runtime. The server-only URL helper adds `/api` to that service base. Do not set the binding variable manually, expose it through `NEXT_PUBLIC_*`, or use it in middleware/build code. Existing standalone development continues to use `BACKEND_API_URL`.

Use a current Vercel CLI from the repository root to exercise both services and the injected binding:

```sh
vercel dev --local
```

Local mode does not pull dashboard environment variables. Keep local credentials in the existing ignored environment files. On Vercel, configure the shared Clerk application and backend provider credentials, and set `FRONTEND_ORIGIN` and `WEBINAR_PUBLIC_ORIGIN` to the public HTTPS deployment origin. Set `LIVEKIT_RECORDING_TEMPLATE_URL` to that origin's `/recording-renderer` route. Configure provider callbacks at the two public webhook paths. The binding is only for the frontend's server-to-server calls; external providers need public URLs.

**Background worker:** `backend/src/worker.ts` starts a Nest application context without an HTTP listener and reuses recording reconciliation, transcription, recap and webinar/email processing. Vercel HTTP functions skip these timer loops; a dedicated worker keeps them alive. Standalone local API development still starts its existing timers. Set `MEETIVOX_BACKGROUND_JOBS=false` on a standalone API process when a separate worker owns the same database; do not set it on the worker. No database schema or provider consent rules change.

`backend/Dockerfile.worker` builds the worker with Node 24 and runs it as a non-root user. Its build context excludes local credentials, caches and generated files. Supply database/provider settings at runtime. A private database CA must be available at the configured runtime path; do not copy `.secrets` or `.env` into the image. The root config starts one `worker` daemon with 1 GiB memory in Sydney (`syd1`) on production deployments; functions use the same region. This matches the current database region, `ap-southeast-2`. A worker accesses the database and providers directly and needs no service binding or public route.

To build and run it with Docker from the repository root:

```sh
docker build -f backend/Dockerfile.worker -t meetivox-worker backend
docker run --rm --env-file backend/.env meetivox-worker
```

Use isolated test configuration for smoke checks. The runtime env file must include any settings normally supplied by `.env.clerk.local`; the image contains neither file. Run only one standalone worker for a database unless concurrency behavior has been reviewed. Vercel rollout overlap can still briefly run old/new instances together; persisted job claims and email idempotency remain in the existing providers. Preview deployments must use separate data and provider settings; this worker entrypoint rejects non-production Vercel environments.

[Vercel Daemons](https://vercel.com/docs/daemons/limits) use provisioned memory even when idle. Hobby currently allows 420 GB-hours and 5 active CPU-hours per month across the team. One 1 GiB instance reaches the memory quota in roughly 17.5 days of continuous operation; processing stops when either quota is exhausted. A Hobby demo is not a full-month always-on worker. Daemons do not run in `vercel dev`; test their Docker image separately.

## Current limitations

- Whiteboard layout at short landscape viewport heights and export download completion need further work.
- Cloud recording, AI processing and email availability depend on provider configuration, permissions and quotas.
- Local recordings capture the media available to the recording browser; abrupt exits can lose unfinished recordings.

## Third-party notices

Preserve the notices in `frontend/public/excalidraw/licenses/`, editor font metadata and `frontend/src/fonts/OFL.txt`. Third-party packages and fonts retain their respective licenses.
