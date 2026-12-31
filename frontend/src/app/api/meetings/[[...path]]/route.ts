import { auth } from '@clerk/nextjs/server';
import { cookies } from 'next/headers';
import { backendApiBaseUrl } from '@/lib/backend-url';

const headers = { 'Cache-Control': 'private, no-store' };
type Context = { params: Promise<{ path?: string[] }> };
const idPattern = /^[0-9a-f-]{36}$/i;

async function proxy(request: Request, context: Context) {
  const session = await auth();
  const { path = [] } = await context.params;

  const isList = request.method === 'GET' && path.length === 0;
  const isCreate = request.method === 'POST' && path.length === 0;
  const isStatus = request.method === 'GET' && path.length === 2 && idPattern.test(path[0]) && path[1] === 'status';
  const isJoin = request.method === 'POST' && path.length === 2 && idPattern.test(path[0]) && path[1] === 'join';
  const isConnected = request.method === 'POST' && path.length === 2 && idPattern.test(path[0]) && path[1] === 'connected';
  const isMicrophoneActivity = request.method === 'POST' && path.length === 2 && idPattern.test(path[0]) && path[1] === 'microphone-activity';
  const isGuest = request.method === 'POST' && path.length === 2 && idPattern.test(path[0]) && path[1] === 'guest';
  const isUnlock = request.method === 'POST' && path.length === 2 && idPattern.test(path[0]) && path[1] === 'unlock';
  const isWaiting = request.method === 'GET' && path.length === 2 && idPattern.test(path[0]) && path[1] === 'waiting';
  const isDecide = request.method === 'POST' && path.length === 2 && idPattern.test(path[0]) && path[1] === 'decide';
  const isEnd = request.method === 'POST' && path.length === 2 && idPattern.test(path[0]) && path[1] === 'end';
  const isCancel = request.method === 'POST' && path.length === 2 && idPattern.test(path[0]) && path[1] === 'cancel';
  const isRecordNotice = request.method === 'POST' && path.length === 3 && idPattern.test(path[0]) && path[1] === 'record' && path[2] === 'notice';
  const isRecording = request.method === 'GET' && path.length === 2 && idPattern.test(path[0]) && path[1] === 'recording';
  const isCollaboration = idPattern.test(path[0] || '') && path[1] === 'collaboration' && (
    (path.length === 2 && ['GET', 'POST'].includes(request.method)) ||
    (path.length === 3 && ['assets','laser','moderate'].includes(path[2]) && request.method === 'POST') ||
    (path.length === 4 && path[2] === 'assets' && /^[a-f0-9]{64}$/.test(path[3]) && request.method === 'GET'));

  const allowed = isMicrophoneActivity || isConnected || isList || isCreate || isStatus || isJoin || isGuest || isUnlock || isWaiting || isDecide || isEnd || isCancel || isRecordNotice || isRecording || isCollaboration;
  if (!allowed) return Response.json({ message: 'Not found.' }, { status: 404, headers });

  // Cookie-based mutations must originate from this app
  if (request.method !== 'GET' && request.headers.get('origin') !== new URL(request.url).origin) {
    return Response.json({ message: 'Invalid request origin.' }, { status: 403, headers });
  }

  // Certain routes require sign-in
  if ((isConnected || isCreate || isList || isWaiting || isDecide || isEnd || isRecordNotice || isRecording) && !session.userId) {
    return Response.json({ message: 'Sign in to access meeting controls.' }, { status: 401, headers });
  }

  try {
    const token = session.userId ? await session.getToken() : null;
    if (session.userId && !token) return Response.json({ message: 'Your session could not be verified. Sign in again.' }, { status: 401, headers });
    const cookieStore = await cookies();
    const guestSecret = path.length > 0 && idPattern.test(path[0]) ? cookieStore.get(`guest_${path[0]}`)?.value : undefined;

    const base = backendApiBaseUrl();
    const query = new URL(request.url).searchParams;
    const allowedQuery = new URLSearchParams();
    for (const key of ['view', 'heartbeat', 'cursor', 'since']) {
      const value = query.get(key);
      if (value) allowedQuery.set(key, value);
    }

    const requestHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) requestHeaders['Authorization'] = `Bearer ${token}`;
    if (guestSecret) requestHeaders['x-meeting-guest'] = guestSecret;

    let bodyText: string | undefined;
    if (request.method === 'POST') {
      try {
        const raw = await request.text();
        if (raw.length > (isCollaboration ? 900000 : 8192)) return Response.json({ message: 'Request is too large.' }, { status: 413, headers });
        bodyText = raw ? JSON.stringify(JSON.parse(raw)) : '{}';
      } catch {
        return Response.json({ message: 'Invalid request.' }, { status: 400, headers });
      }
    }

    const targetUrl = `${base}/meetings${path.length ? '/' + path.join('/') : ''}${allowedQuery.toString() ? '?' + allowedQuery.toString() : ''}`;
    const result = await fetch(targetUrl, {
      method: request.method,
      headers: requestHeaders,
      body: bodyText,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });

    const payload = await result.json();
    if (!result.ok) {
      return Response.json(
        { message: payload.message || 'Meeting request failed.' },
        { status: result.status, headers },
      );
    }

    const secret = payload.guestSecret;
    delete payload.guestSecret;
    const response = Response.json(payload, { headers });
    // If a guest secret was returned, persist in secure HttpOnly cookie
    if (isGuest && typeof secret === 'string' && /^[A-Za-z0-9_-]{43}$/.test(secret) && idPattern.test(path[0])) {
      response.headers.append(
        'Set-Cookie',
        `guest_${path[0]}=${secret}; Path=/api/meetings/${path[0]}; HttpOnly; SameSite=Lax; Max-Age=28800${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`,
      );
    }

    return response;
  } catch {
    return Response.json({ message: 'The meeting service could not be reached. Please retry.' }, { status: 503, headers });
  }
}

export const GET = proxy;
export const POST = proxy;
