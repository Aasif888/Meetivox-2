import 'server-only';

/** Share the stable public domain, never an individual Vercel deployment URL. */
export function publicOrigin(): string | undefined {
  if (process.env.NODE_ENV !== 'production' && process.env.VERCEL !== '1') return;
  const candidates = [process.env.FRONTEND_ORIGIN,
    process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`];
  for (const value of candidates) {
    if (!value) continue;
    try {
      const url = new URL(value.trim());
      if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/' &&
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && !url.hostname.endsWith('.localhost')) return url.origin;
    } catch { /* Fall back to the deployment's production domain or the current origin. */ }
  }
}
