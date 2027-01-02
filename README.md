# Meetivox

A video meeting and webinar platform for conversations, shared whiteboards and meeting follow-ups. Meetivox brings live sessions, event registration, recordings, transcription and AI recaps into one workspace.

## Features

- **Meetings:** instant and scheduled rooms, guest admission, microphone and camera controls, screen sharing, room layouts and host spotlight.
- **Whiteboard:** shared drawing, multiple pages, text, images, equations, undo/redo, exports and host-managed editing permissions.
- **Webinars:** public event pages, registration, private invitation links, calendar downloads, attendee chat, Q&A, polls and attendance exports.
- **Recordings:** cloud recording through LiveKit Egress and Backblaze B2, with an optional browser-based local recording flow.
- **Transcription and recaps:** automatic meeting notes through Deepgram and Gemini, local speech detection before external AI calls, searchable transcripts and saved participant names.
- **Workspace:** meeting history, recording playback, recaps and activity views behind Clerk authentication.

Cloud recording, transcription, summaries and invitation emails require the corresponding services to be configured. Meeting audio for notes is separate from the optional **Record video** control; participants are informed before joining.

[Setup](#getting-started) · [Recording and AI](#recording-ai-and-email-setup) · [Storage](#meeting-content-and-access) · [Testing](#testing) · [Deployment](#build-and-deployment)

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
│   ├── test/                Backend regression tests and synthetic audio fixtures
│   └── package.json
├── vercel.json              Frontend/backend services and background worker
└── README.md
```

The frontend and backend are separate npm applications. Each has its own lockfile; there is no root package installation. This README is the project's single documentation entry point. Local review reports, screenshots, build output and credentials are not part of the Git repository.

## Getting started

### Requirements

- Node.js **22.22 or later within Node 22**, or **Node 24**, and npm.
- Clerk, PostgreSQL and LiveKit configuration for authenticated meeting flows.
- Provider credentials for the optional recording, AI and email features you want to enable.
- FFmpeg on workers that process meeting audio; FFprobe is also required for audio regression tests. The worker Docker image includes both.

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
| Database | `DATABASE_URL`, `DATABASE_SSL_CA` (Vercel) or `DATABASE_SSL_CA_FILE` (local file path), optional `DATABASE_POOL_MAX` |
| LiveKit | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` |
| Recording renderer | `LIVEKIT_RECORDING_TEMPLATE_URL` |
| Backblaze B2 | `B2_BUCKET_NAME`, `B2_ENDPOINT`, `B2_REGION`, `B2_ACCESS_KEY_ID`, `B2_SECRET_ACCESS_KEY` |
| Transcription | `DEEPGRAM_API_KEY`, `TRANSCRIPTION_ENABLED` |
| Summaries | `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_SUMMARIES_ENABLED` |
| Worker | `MEETIVOX_BACKGROUND_JOBS`, optional `FFMPEG_PATH` |
| Webinars | `WEBINARS_ENABLED`, `WEBINAR_PUBLIC_ORIGIN`, `WEBINAR_TOKEN_KEYS`, `WEBINAR_TOKEN_KEY_ID` |
| Invitation email | `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_DOMAIN_ID`, `RESEND_WEBHOOK_SECRET` |
| Reverse proxy, when applicable | `TRUSTED_PROXY_CIDRS` |

Use the same Clerk application for both services. `WEBINARS_ENABLED=true` enables webinars. Configure transcription and summaries for automatic meeting notes; there is no per-meeting transcription-disable option. `TRANSCRIPTION_ENABLED` and `AI_SUMMARIES_ENABLED` are deployment settings, not attendee controls. Set `GEMINI_MODEL` to a model available to your configured project.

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

Existing deployments must include the independent meeting-audio, recap audio-detection and transcript speaker-name migrations (`20261228150000`, `20261231080000` and `20261231100000`). Coordinate the audio migration with the API and worker update: the older recording-start code uses a single-recording constraint replaced by that migration. Applying the schema alone while an old worker remains active is not a complete upgrade.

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
Meeting audio capture → verified audio → local speech detection → transcription → meaningful transcript → summary
```

Confirmed empty captures finish as **No audio captured**. Complete recordings without speech finish as **No speech detected**. Both skip external AI calls and retain whiteboard notes. Automatic transcription remains enabled for speech. Capture, storage and processing errors remain failures. Webinar hosts control whether a recap is published to attendees.

The six meeting recap states are **In progress**, **Processing**, **Ready**, **No audio captured**, **No speech detected** and **Failed**. Whiteboard Notes remains available independently of AI output. Persisted job claims prevent concurrent processing; uncertain provider submissions are not automatically repeated. Only bounded, explicitly retryable failures are retried.

## Meeting content and access

| Content | Storage |
| --- | --- |
| Whiteboard pages, drawings and text | PostgreSQL `MeetingCollaboration.state` |
| Whiteboard image assets and acknowledged operations | `MeetingBoardAsset` and `MeetingOperation` |
| Transcript text, timestamps and speaker assignments | `RecordingTranscript` |
| Summary, decisions and action items | `RecordingSummary` |
| Recap preferences and processing consent | `MeetingAiRecap` |
| Cloud audio/video | Private B2 objects; metadata in PostgreSQL |
| Browser-local recordings | IndexedDB in the recording browser profile |

Whiteboard **Saved** means the database transaction succeeded. Ended-meeting boards reload through the authenticated collaboration API and return to AI Recap. Live whiteboards use floating controls and a contextual Style panel; downloads are available in the post-meeting Whiteboard Notes viewer.

Meeting audio for automatic notes is independent of optional video clips. Stopping or deleting a video does not remove independent meeting notes. Deleting meeting notes removes their source audio, transcript and summary while preserving those video clips. Legacy video-derived recaps still depend on their source video. Existing access, expiry and deletion policies apply to stored content.

**Sharing and updates:** new meetings default to **Participants who joined**, so their recap, transcript, whiteboard notes and any cloud videos appear after the meeting ends in the accounts of participants who joined while signed in and were not removed. Hosts can choose **Only me** during creation or change access through **AI Recap → More options → Sharing** / **Recordings → Sharing**. Existing meetings keep their saved sharing settings; use these controls to share an older private meeting. Guests are not linked to accounts created later. Video/transcript downloads require the host's separate permission. Switching back to **Only me** revokes future access; already downloaded files cannot be recalled. Video still requires the host to start cloud recording. Local recordings never sync to another account—download and send those files separately.

Recap and cloud recording lists check for updates every 10 seconds while visible, including when empty, and refresh on focus or reconnection. Analytics refreshes every 30 seconds: AI summaries include accessible shared recaps, meeting activity counts hosted meetings, and storage counts only owned cloud files. Refreshes do not enqueue AI jobs or repeat transcription. No realtime subscription or additional database migration is required for these updates.

Transcript names come from saved meeting profiles populated by the signed-in account; guests keep their chosen guest name. An ended meeting with exactly one joined participant and one detected voice uses that name automatically. For group recordings, the host can open **Transcript → Transcript options → Identify speakers** to match voices to joined participants. Assignments persist and appear in search, filters, Copy and TXT/SRT downloads. Shared viewers cannot edit names or read private account identifiers, and exports follow the host's download permission.

The current audio source is a mixed LiveKit room recording. Fully automatic attribution of group speech to accounts is not implemented: voice numbers are not participant IDs or join order. Separate participant-linked capture would be needed for that flow. Unmatched voices retain numbered labels rather than guessed names.

## Recording, AI and email setup

**Cloud recording:** configure LiveKit Egress and a private B2 bucket. Set `LIVEKIT_RECORDING_TEMPLATE_URL` to the public HTTPS frontend `/recording-renderer` route. Configure the LiveKit webhook to reach the backend `/api/webhooks/livekit` endpoint. Keep recorder URLs and their room tokens out of access logs.

**Local recording:** the host can start recording from the room's More menu. Browser capture permission is required. The selected tab or window supplies video, and subscribed room audio is mixed into the recording. Files remain in that browser profile's IndexedDB; download them before clearing browser data. Signing out does not delete them.

**Transcription and summaries:** configure Deepgram and Gemini on the backend. The worker first runs local Silero VAD using the bundled model, with native-runtime telemetry disabled. Install FFmpeg on standalone workers (or set `FFMPEG_PATH` to its executable); `Dockerfile.worker` includes it. No separate model download or VAD API key is needed. Full original audio is submitted only when speech is detected, and summary generation requires meaningful transcript text. Provider access, participant notice and existing consent rules still apply.

VAD uses private, size-limited temporary files, removed after success, error or cancellation. Its startup/periodic cleanup removes abandoned files older than one hour after a crash. Mount the worker temporary directory on private ephemeral storage (preferably tmpfs). Existing cloud audio expiry and transcript/summary deletion policies are unchanged.

**Webinar email:** configure an owned, verified Resend sending domain and a matching sender. The API key needs sending access and access to the configured domain's status. Register the backend `/api/webhooks/resend` endpoint for `email.bounced` and `email.complained`, then save its signing secret. `WEBINAR_PUBLIC_ORIGIN` must be a public frontend URL for external attendees.

**Offline transcription:** the downloadable helper requires Python, FFmpeg, whisper.cpp and a local model. It produces TXT and SRT files without uploading the recording:

```sh
python frontend/public/tools/meetivox-transcribe.py recording.webm --model /path/to/model.bin --whisper /path/to/whisper-cli --output /path/to/transcripts
```

Offline transcripts are not automatically imported into AI recaps.

## Testing

Run `npm run typecheck` in both `backend/` and `frontend/`. The frontend command generates Next.js route types first, so a fresh checkout does not depend on another developer's build cache. `next-env.d.ts` is generated locally and excluded from Git.

From `backend/`, these focused checks use synthetic input and mocked external providers:

```sh
node test/meeting-errors.cjs
node test/recording-client.cjs
node test/summary-format.cjs
node test/webinar-links.cjs
node test/webinar-room.cjs
```

From `frontend/`, run `node test/links.cjs` to check invitation URLs, sign-in return destinations, public-domain selection and webinar calendar links. These link tests do not send emails, join meetings or call external services.

Run `node test/visible-polling.cjs` and `node test/recording-sharing-proxy.cjs` from `frontend/` to check automatic refresh, hidden-tab cleanup, overlapping requests, session forwarding and request-origin restrictions without external services.

Local speech detection uses the real bundled VAD model with synthetic audio and requires FFmpeg and FFprobe in `PATH` (or `FFMPEG_PATH` and `FFPROBE_PATH`):

```sh
node test/local-speech-detection.cjs
```

The two WAV fixtures in `backend/test/fixtures/` were generated locally with Windows Speech Synthesis. `short.wav` contains “Yes.”; `conversation.wav` contains “Please send the meeting notes tomorrow. Yes, I will share the draft.” They contain no real meeting audio, participant data or music. The test creates quiet, delayed and overlapping variants in its own temporary directory and removes them afterwards.

For recording lifecycle and processing tests, set `TEST_DATABASE_URL` to an **isolated local PostgreSQL database** with all migrations applied, and stop any API/worker using that test database. Then run these tests sequentially from `backend/`:

```sh
node test/automatic-recording.cjs
node test/recap-audio-pipeline.cjs
node test/database-concurrency.cjs
node test/recording-io-concurrency.cjs
```

Persistence, speaker-identity, recording-sharing and webinar-engagement tests create their own disk-backed or in-memory databases. Install `@electric-sql/pglite` in a separate test runtime and set `PGLITE_TEST_MODULE` to that package's directory before running:

```sh
node test/meeting-content-persistence.cjs
node test/transcript-speakers.cjs
node test/recording-sharing.cjs
node test/webinar-engagement.cjs
```

The sharing test uses its own in-memory PGlite database and exercises joined-participant access, private meetings, removed participants, downloads, analytics and revocation through the actual backend services.

`webinar-engagement.cjs` uses two named attendee sessions to check shared messages, question votes and answer status, private poll totals, host permissions, revocation, duplicate submissions and refresh notifications. `webinar-room.cjs` verifies the actual LiveKit token grants and room-wide notification call without contacting a media server. From `frontend/`, run `node test/webinar-sync.cjs` for coalesced real-time refresh, request limits, fallback refresh and cleanup after leaving a webinar panel.

Do not point these tests at production or shared meeting data. A PGlite socket fixture must use one connection (`DATABASE_POOL_MAX=1` and server `maxConnections: 1`) and one process at a time; it is not a substitute for a multi-session PostgreSQL server.

The regression checks cover persistence after restart, permissions, independent audio/video capture, silence/speech decisions, duplicate-job protection, provider failures and speaker assignments. Mocked provider tests do not verify real Clerk, LiveKit, B2, Deepgram or Gemini integration; run a separate authenticated meeting smoke test in a configured environment before release.

## Build and deployment

Run inside each application folder:

```sh
npm run typecheck
npm run build
npm run start
```

For deployment, set `NODE_ENV=production`, use HTTPS, configure production origins and provide trusted database certificates. Set the backend `HOST=0.0.0.0` when the hosting environment needs an externally reachable bind address. Build the frontend with its intended public environment values.

The current public website is `https://meetivox-pi.vercel.app`. Set `FRONTEND_ORIGIN` to this value in **both** deployed applications and `WEBINAR_PUBLIC_ORIGIN` to the same value in the backend. Meeting invitations use `/meet/<meeting-id>`; webinar shares and calendar downloads use `/webinar/<slug>`. Private webinar email links use `/webinar/<slug>/join` with the access token in the fragment. Use the website origin without a path, query or fragment; never use the internal backend service address. Local development continues to use its local origin, and those localhost links work only on that computer.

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

Check the current [Vercel Daemon limits](https://vercel.com/docs/daemons/limits) and your plan's worker capacity before relying on continuous processing. Test the worker Docker image separately from the HTTP services.

## Current limitations

- Group transcript speakers require host matching; separate participant-track transcription is not implemented.
- VAD favors retaining short and quiet speech. Background noise can occasionally pass detection and incur a transcription call.
- Whiteboard controls expose only properties supported by the installed engine: the eraser removes whole objects; equations are rendered image assets. Tool preferences persist within the current whiteboard session.
- Cloud recording, AI processing and email availability depend on provider configuration, permissions and quotas.
- Local recordings capture the media available to the recording browser; abrupt exits can lose unfinished recordings.
- Physical mobile devices and authenticated multi-participant media flows need environment-level smoke tests in addition to browser fixtures.

## Third-party notices

Preserve the notices in `frontend/public/excalidraw/licenses/`, editor font metadata and `frontend/src/fonts/OFL.txt`. Third-party packages and fonts retain their respective licenses.
