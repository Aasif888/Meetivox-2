/** Validate the public website origin before creating email links. */
export function webinarPublicOrigin(value = process.env.WEBINAR_PUBLIC_ORIGIN): string {
  if (!value) throw new Error('Webinar public origin is not configured.');
  const url = new URL(value.trim());
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost');
  const local = process.env.NODE_ENV !== 'production' && url.protocol === 'http:' && url.hostname === 'localhost';
  if (!(url.protocol === 'https:' && !loopback || local) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) throw new Error('Invalid webinar public origin.');
  return url.origin;
}

export function webinarAccessLink(slug: string, token: string): string {
  const url = new URL(`/webinar/${encodeURIComponent(slug)}/join`, webinarPublicOrigin());
  // Keep the private credential in the fragment, away from request URLs and referrers.
  url.hash = new URLSearchParams({ tk: token }).toString();
  return url.href;
}
