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
| `NEXT_PUBLIC_API_URL` | Optional API URL fallback used by some proxy routes. |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Optional Supabase client integration. Core database access runs through the backend. |

**Backend — `backend/.env`**

| Configuration | Variables |
| --- | --- |
| Server | `PORT` (default `4000`), `HOST` (default `127.0.0.1`), `FRONTEND_ORIGIN` (locally `http://localhost:3000`) |
| Clerk | `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY` |
| Database | `DATABASE_URL`, `DATABASE_SSL_CA_FILE` |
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

The backend uses parameterized `pg` queries through `RecordingDatabase`; Prisma manages the schema and migrations. For a database requiring a private CA, configure `DATABASE_SSL_CA_FILE` with the trusted certificate path. Production connections verify certificates. Remote development without an explicitly verified connection can use the legacy unverified TLS fallback; configure the CA for verification. Prisma CLI connection settings are separate from the runtime helper. See [Supabase SSL configuration](https://supabase.com/docs/guides/platform/ssl-enforcement).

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

## Current limitations

- Whiteboard layout at short landscape viewport heights and export download completion need further work.
- Cloud recording, AI processing and email availability depend on provider configuration, permissions and quotas.
- Local recordings capture the media available to the recording browser; abrupt exits can lose unfinished recordings.

## Third-party notices

Preserve the notices in `frontend/public/excalidraw/licenses/`, editor font metadata and `frontend/src/fonts/OFL.txt`. Third-party packages and fonts retain their respective licenses.
