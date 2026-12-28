// Keep marketing/authentication layouts separate from the signed-in workspace.
export const applicationPaths = ['/dashboard', '/meetings', '/recaps', '/analytics', '/webinars', '/webinar', '/settings', '/meeting', '/meet', '/summary', '/recording-renderer'];
export function isApplicationPath(path: string) {
  // The product overview is public; event registration and broadcast routes keep their own shells.
  if (path === '/webinar' || path === '/webinar/') return false;
  return applicationPaths.some((base) => path === base || path.startsWith(`${base}/`));
}
