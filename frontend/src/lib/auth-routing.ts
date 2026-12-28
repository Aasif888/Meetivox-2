export function isAuthPath(pathname: string): boolean {
  return /^\/(?:sign-in|sign-up|login|signup)(?:\/|$)/.test(pathname);
}

/** Keep same-origin return paths, including query/hash, without auth loops. */
export function safeAuthReturn(value: string | null, origin: string): string {
  if (!value || /[\\\u0000-\u0020]/.test(value)) return '/dashboard';
  try {
    const url = new URL(value, origin);
    const decodedPath = decodeURIComponent(url.pathname);
    if (url.origin !== origin || url.username || url.password ||
      !value.startsWith('/') && !value.startsWith(`${origin}/`) ||
      decodedPath.startsWith('//') || decodedPath.includes('\\') || isAuthPath(decodedPath)) return '/dashboard';
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/dashboard';
  }
}
