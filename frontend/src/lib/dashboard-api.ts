export type DashboardData = {
  version: 1;
  state?: 'initial' | 'active' | 'unavailable';
  periods?: Record<string, { completedMeetings: number; meetingHours: number; readySummaries: number }>;
  capabilities: Record<'meetings' | 'scheduling' | 'joining' | 'recordings' | 'summaries' | 'webinars', boolean>;
  metrics: Record<'completedMeetings' | 'readySummaries' | 'recordingBytes' | 'upcomingMeetings', number | null>;
  availability: Record<'meetings' | 'recaps' | 'activity', string>;
};

export async function getDashboard(signal: AbortSignal, token?: string): Promise<DashboardData> {
  // Clerk verifies this session bearer on the server; no client user ID is used.
  const response = await fetch('/api/dashboard', {
    credentials: 'same-origin', cache: 'no-store', signal,
    ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
  });
  if (!response.ok) throw new Error(response.status === 401
    ? 'Your session could not be verified. Please sign in again.'
    : response.status === 403 ? 'You do not have permission to view this workspace.'
    : response.status === 502 ? 'The meeting service could not verify the app connection. Please check the backend Clerk configuration.'
    : response.status === 503 ? 'The meeting service is offline or authentication is not configured. Please try again shortly.'
      : 'The meeting service could not be reached. Please try again.');
  const data = await response.json();
  const metricKeys = ['completedMeetings', 'readySummaries', 'recordingBytes', 'upcomingMeetings'];
  const capabilityKeys = ['meetings', 'scheduling', 'joining', 'recordings', 'summaries', 'webinars'];
  if (data?.version !== 1 || !data.metrics || !data.capabilities || !data.availability ||
    !metricKeys.every(key => data.metrics[key] === null || (Number.isFinite(data.metrics[key]) && data.metrics[key] >= 0)) ||
    !capabilityKeys.every(key => typeof data.capabilities[key] === 'boolean') ||
    !['meetings', 'recaps', 'activity'].every(key => typeof data.availability[key] === 'string')) {
    throw new Error('The meeting service returned an unexpected response. Please try again.');
  }
  if (data.periods && !Object.values(data.periods).every(period => period &&
    ['completedMeetings', 'meetingHours', 'readySummaries'].every(key => {
      const value = (period as Record<string, unknown>)[key];
      return typeof value === 'number' && Number.isFinite(value) && value >= 0;
    }))) throw new Error('The meeting service returned invalid activity metrics. Please try again.');
  return data;
}

export function formatBytes(bytes: number) {
  if (bytes === 0) return '0 B';
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 4);
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(bytes / 1024 ** unit)} ${['B', 'KB', 'MB', 'GB', 'TB'][unit]}`;
}

// Treat links as input, never destinations. Only our known room path is valid.
export function parseMeetingIdentifier(input: string): string {
  let value = input.trim();
  if (/^https?:\/\//i.test(value)) {
    const url = new URL(value);
    if (url.username || url.password) throw new Error('Use a meeting link without embedded credentials.');
    const match = /^\/(?:meeting|meet)\/([^/]+)\/?$/.exec(url.pathname);
    if (!match) throw new Error('Use a Meetivox meeting link or meeting code.');
    value = decodeURIComponent(match[1]);
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{5,63}$/.test(value)) {
    throw new Error('Enter a code with 6–64 letters, numbers, hyphens, or underscores.');
  }
  return value;
}
