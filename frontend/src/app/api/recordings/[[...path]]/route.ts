import { auth } from '@clerk/nextjs/server';
import { backendApiBaseUrl } from '@/lib/backend-url';

const headers = { 'Cache-Control': 'private, no-store' };
type Context = { params: Promise<{ path?: string[] }> };
const idPattern = /^[0-9a-f-]{36}$/i;

async function proxy(request: Request, context: Context) {
  try {
  const session = await auth();
  if (!session.userId) return Response.json({ message: 'Sign in to view recordings.' }, { status: 401, headers });
  const { path = [] } = await context.params;
  // Only the recording UI operations are proxied, never arbitrary backend URLs.
  const list = request.method === 'GET' && path.length === 0;
  const link = request.method === 'POST' && path.length === 2 && idPattern.test(path[0]) && ['playback', 'download', 'stop'].includes(path[1]);
  const start = request.method === 'POST' && path.length === 3 && path[0] === 'meetings' && idPattern.test(path[1]) && path[2] === 'start';
  const remove = request.method === 'DELETE' && path.length === 1 && idPattern.test(path[0]);
  const transcript = ['GET', 'POST'].includes(request.method) && path.length === 2 && idPattern.test(path[0]) && path[1] === 'transcript';
  const speakers = request.method === 'POST' && path.length === 3 && idPattern.test(path[0]) && path[1] === 'transcript' && path[2] === 'speakers';
  const recap = ['GET', 'POST'].includes(request.method) && path.length === 3 && path[0] === 'meetings' && idPattern.test(path[1]) && path[2] === 'recap';
  const sharing = ['GET', 'POST'].includes(request.method) && path.length === 3 && path[0] === 'meetings' && idPattern.test(path[1]) && path[2] === 'sharing';
  if (!list && !link && !start && !remove && !transcript && !speakers && !recap && !sharing) return Response.json({ message: 'Not found.' }, { status: 404, headers });
  // Cookie-based mutations must originate from this app. Bearer identity is
  // still verified by Clerk and again by the backend.
  if (request.method !== 'GET' && request.headers.get('origin') !== new URL(request.url).origin) {
    return Response.json({ message: 'Invalid request origin.' }, { status: 403, headers });
  }
    const token = await session.getToken();
    if (!token) return Response.json({ message: 'Your session has expired.' }, { status: 401, headers });
    let body: string | undefined;
    if ((recap || start || speakers || sharing) && request.method === 'POST') {
      const raw = await request.text();
      if (raw.length > 1024) return Response.json({ message: 'Request is too large.' }, { status: 413, headers });
      try { body = JSON.stringify(JSON.parse(raw)); } catch { return Response.json({ message: 'Invalid request.' }, { status: 400, headers }); }
    }
    if (transcript && request.method === 'POST') {
      const raw = await request.text();
      if (raw.length > 1024) return Response.json({ message: 'Request is too large.' }, { status: 413, headers });
      let input;
      try { input = JSON.parse(raw); } catch { return Response.json({ message: 'Invalid transcription request.' }, { status: 400, headers }); }
      if (!input || typeof input !== 'object' || Array.isArray(input) || input.consent !== true || !['multi', 'en', 'hi'].includes(input.language) || Object.keys(input).some(key => !['consent', 'language'].includes(key))) return Response.json({ message: 'Choose a supported language and confirm audio processing.' }, { status: 400, headers });
      body = JSON.stringify({ language: input.language, consent: true });
    }
    const base = backendApiBaseUrl();
    const query = new URL(request.url).searchParams;
    const allowedQuery = new URLSearchParams();
    for (const key of ['limit', 'cursor', 'scope', 'view']) { const value = query.get(key); if (value) allowedQuery.set(key, value); }
    const result = await fetch(`${base}/recordings${path.length ? '/' + path.join('/') : ''}?${allowedQuery}`, {
      method: request.method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(request.method === 'GET' ? 20000 : 40000),
    });
    if (!result.headers.get('content-type')?.includes('application/json')) {
      return Response.json({ message: 'The recording service returned an unexpected response. Please retry.' }, { status: 502, headers });
    }
    const payload = await result.json().catch(() => null);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return Response.json({ message: 'The recording service returned an unexpected response. Please retry.' }, { status: 502, headers });
    }
    if (!result.ok) return Response.json({ message: result.status === 401 ? 'The recording service could not verify your session.' : payload.message || 'Recording request failed.' }, { status: result.status === 401 ? 502 : result.status, headers });
    return Response.json(payload, { status: result.status, headers });
  } catch { return Response.json({ message: 'The recording service could not be reached. Please retry.' }, { status: 503, headers }); }
}
export const GET = proxy;
export const POST = proxy;
export const DELETE = proxy;
