export type Recording = {
  recapAudience?: 'HOST' | 'JOINED'; allowDownloads?: boolean;
  meetingActive?: boolean;
  captureKind?: 'VIDEO' | 'AUDIO'; automaticRecap?: boolean;
  id: string; meetingId: string; title: string; owner: boolean;
  status: 'STARTING' | 'RECORDING' | 'PROCESSING' | 'READY' | 'NO_AUDIO' | 'FAILED' | 'DELETING' | 'DELETED' | 'EXPIRED';
  sizeBytes: number; durationSeconds: number | null; createdAt: string; expiresAt: string | null;
  partialCapture: boolean; canDownload: boolean; error: string | null;
};
export type RecordingList = { items: Recording[]; nextCursor: string | null };
export class RecordingRequestError extends Error {
  constructor(message: string, public readonly retryable = false) { super(message); this.name = 'RecordingRequestError'; }
}
function transportError(error: unknown, signal?: AbortSignal): never {
  if ((error instanceof Error && error.name === 'TimeoutError') || signal?.reason?.name === 'TimeoutError') {
    throw new RecordingRequestError('Recordings are taking longer than usual to load. Please try again.', true);
  }
  if (signal?.aborted) throw error;
  throw new RecordingRequestError('Unable to reach recordings. Check your connection and try again.', true);
}
export async function recordingRequest<T>(path: string, token?: string, method = 'GET', signal?: AbortSignal, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/recordings${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), Accept: 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal });
  } catch (error) {
    transportError(error, signal);
  }
  const invalidResponse = response.status === 401
    ? 'Sign in to view your recordings.'
    : response.status === 404
      ? 'The recording service is unavailable. Refresh the page and try again.'
      : 'The recording service returned an unexpected response. Please try again.';
  const retryable = [408, 429, 502, 503, 504].includes(response.status);
  if (!response.headers.get('content-type')?.includes('application/json')) throw new RecordingRequestError(invalidResponse, retryable);
  const data = await response.json().catch(error => {
    if (signal?.aborted || error?.name === 'TimeoutError') transportError(error, signal);
    throw new RecordingRequestError(invalidResponse, retryable);
  });
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(invalidResponse);
  if (!response.ok) throw new RecordingRequestError(typeof data.message === 'string' ? data.message : 'Recording request failed.', retryable);
  if (method === 'GET' && (!path || path.startsWith('?')) && (!Array.isArray(data.items) || !(data.nextCursor === null || typeof data.nextCursor === 'string'))) {
    throw new Error(invalidResponse);
  }
  return data as T;
}
