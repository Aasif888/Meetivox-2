export type Recording = {
  id: string; meetingId: string; title: string; owner: boolean;
  status: 'STARTING' | 'RECORDING' | 'PROCESSING' | 'READY' | 'FAILED' | 'DELETING' | 'DELETED' | 'EXPIRED';
  sizeBytes: number; durationSeconds: number | null; createdAt: string; expiresAt: string | null;
  partialCapture: boolean; canDownload: boolean; error: string | null;
};
export type RecordingList = { items: Recording[]; nextCursor: string | null };
export async function recordingRequest<T>(path: string, token?: string, method = 'GET', signal?: AbortSignal, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/recordings${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), Accept: 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('Unable to reach recordings. Check your connection and try again.');
  }
  const invalidResponse = response.status === 401
    ? 'Sign in to view your recordings.'
    : response.status === 404
      ? 'The recording service is unavailable. Refresh the page and try again.'
      : 'The recording service returned an unexpected response. Please try again.';
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error(invalidResponse);
  const data = await response.json().catch(() => { throw new Error(invalidResponse); });
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(invalidResponse);
  if (!response.ok) throw new Error(typeof data.message === 'string' ? data.message : 'Recording request failed.');
  if (method === 'GET' && (!path || path.startsWith('?')) && (!Array.isArray(data.items) || !(data.nextCursor === null || typeof data.nextCursor === 'string'))) {
    throw new Error(invalidResponse);
  }
  return data as T;
}
