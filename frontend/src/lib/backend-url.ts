import 'server-only';

// Read bindings inside request handlers: Vercel does not resolve them at build
// time or in middleware. The binding is a service base, not the /api base.
export function backendApiBaseUrl(): string {
  const binding = process.env.BACKEND_SERVICE_URL;
  if (binding) {
    const base = new URL(binding);
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
      throw new Error('Invalid backend service binding.');
    }
    base.pathname = `${base.pathname.replace(/\/+$/, '')}/api`;
    return base.toString().replace(/\/$/, '');
  }

  // Never send Vercel traffic to a stale public URL or back into this frontend.
  if (process.env.VERCEL === '1') {
    throw new Error('The backend service binding is unavailable.');
  }

  // Existing standalone and local deployments configure the full API base.
  return (process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000/api').replace(/\/+$/, '');
}
