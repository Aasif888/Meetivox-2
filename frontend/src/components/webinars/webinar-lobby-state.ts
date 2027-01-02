import type { Webinar } from './webinar-api';

export function webinarLobbyState(webinar: Webinar, now: number, host: boolean, hasAccess = true) {
  if (webinar.status === 'CANCELLED') return { title: 'This webinar was cancelled', message: 'The host has cancelled this event.', canJoin: false };
  if (webinar.status === 'ENDED' || webinar.endedAt) return { title: 'This webinar has ended', message: webinar.recapPublished ? 'A replay is available on the event page.' : 'Check the event page for any replay shared by the host.', canJoin: false };
  if (!host && !hasAccess) return { title: 'Use your private access link', message: 'Open the link in your registration email, or return to the event page to register.', canJoin: false };
  const opensAt = new Date(webinar.scheduledAt).getTime() - (host ? 30 * 60 * 1000 : 0);
  if (now < opensAt) return { title: host ? 'Your setup opens soon' : 'You’re early', message: `${host ? 'Host setup' : 'The webinar'} opens in ${Math.max(1, Math.ceil((opensAt - now) / 60000))} minutes. You can keep this page open.`, canJoin: false };
  if (host) return { title: 'Ready to host?', message: now < new Date(webinar.scheduledAt).getTime() ? 'You can enter setup now. Attendees can join at the scheduled time.' : 'Attendees can join after you start the webinar.', canJoin: true };
  if (webinar.status === 'LIVE') return { title: 'Ready to watch?', message: 'Join as a viewer. Your camera and microphone stay off.', canJoin: true };
  return { title: 'Waiting for your host', message: 'Keep this page open. We’ll let you know when the host starts.', canJoin: false };
}
