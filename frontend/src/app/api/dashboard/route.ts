import { auth } from '@clerk/nextjs/server';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET() {
  // Clerk verifies the incoming cookie or bearer; never trust a caller's user ID.
  const session = await auth();
  if (!session.userId) return Response.json({ error: 'Sign in to view your workspace.' }, { status: 401, headers });
  try {
    const token = await session.getToken();
    if (!token) return Response.json({ error: 'Your session has expired.' }, { status: 401, headers });
    const base = (process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000/api').replace(/\/$/, '');
    const response = await fetch(`${base}/dashboard`, {
      headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
      signal: AbortSignal.timeout(10000), redirect: 'error',
    });
    if (!response.ok) return Response.json({ error: 'Meeting service request failed.' }, {
      // Our session was verified above. An upstream 401 is a backend auth
      // problem, not proof that the browser user has signed out.
      status: response.status === 401 ? 502 : response.status === 403 ? 403 : 503, headers,
    });
    return Response.json(await response.json(), { headers });
  } catch {
    // Do not expose internal addresses, provider errors, or session tokens.
    return Response.json({ error: 'The meeting service is offline or not configured.' }, { status: 503, headers });
  }
}
