'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { meetingRequest } from '@/lib/meeting-api';

export type BoardElement = Record<string, unknown> & { id: string; type: string; revision: number; isDeleted?: boolean; fileId?: string };
export type BoardPage = { id: string; title: string; background: 'plain' | 'grid' | 'ruled'; elements: BoardElement[] };
export type CollaborationState = {
  spotlightTarget?: string | null;
  pages: BoardPage[]; teacherPage: string; stage: 'video' | 'screen' | 'board';
  editors: string[]; revoked?: string[]; everyone: boolean; locked: boolean;
  messages: { id: string; senderId: string; sender: string; text: string; at: string }[];
  hands: Record<string, boolean>; reactions: Record<string, { value: string; until: number }>;
  unmuteRequests: Record<string, string>;
};
type Snapshot = { videoRecording?: boolean; audioStatus?: string; version: number; state?: CollaborationState; hostId: string; isHost: boolean; canDraw: boolean; readOnly: boolean; assetIds: string[]; lasers: { actor: string; name: string; pageId: string; x: number; y: number; until: number }[] };
export function useCollaboration(meetingId: string) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null); const [error, setError] = useState('');
  const latest = useRef<Snapshot | null>(null); const alive = useRef(true); const loading = useRef(false);
  const retryAfter = useRef(0);
  const accept = useCallback((next: Partial<Snapshot> & { version: number }) => {
    if (!alive.current || next.version < (latest.current?.version ?? -1)) return;
    const value = { ...latest.current, ...next, state: next.state ?? latest.current?.state } as Snapshot;
    latest.current = value; setSnapshot(value);
  }, []);
  const refresh = useCallback(async () => {
    if (loading.current) return; loading.current = true;
    try { const result = await meetingRequest<Snapshot>(`/${meetingId}/collaboration?since=${latest.current?.version ?? -1}`); accept(result); retryAfter.current = 0; if (alive.current) setError(''); }
    catch (cause) { retryAfter.current = Date.now() + 5000; if (alive.current) setError(cause instanceof Error ? cause.message : 'Meeting collaboration is unavailable.'); }
    finally { loading.current = false; }
  }, [meetingId, accept]);
  useEffect(() => {
    alive.current = true; void refresh();
    // Small initial cohorts: authenticated snapshots only when revision changes.
    // No pixels or data URLs are sent on pointer movement. Back off when hidden.
    const tick = () => { if (!document.hidden && Date.now() >= retryAfter.current) void refresh(); };
    const timer = setInterval(tick, 1000); document.addEventListener('visibilitychange', tick);
    return () => { alive.current = false; clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [refresh]);
  const command = useCallback(async (input: Record<string, unknown>) => {
    const result = await meetingRequest<Snapshot>(`/${meetingId}/collaboration`, { id: crypto.randomUUID(), ...input });
    accept(result); if (alive.current) setError(''); return result;
  }, [meetingId, accept]);
  return { snapshot, state: snapshot?.state, error, refresh, command };
}
