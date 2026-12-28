'use client';

import { useAuth } from '@clerk/nextjs';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { getDashboard, type DashboardData } from '@/lib/dashboard-api';

type State = { data: DashboardData | null; loading: boolean; error: string | null; retry: () => void; firstName: string };
const Context = createContext<State | null>(null);

export function DashboardDataProvider({ firstName, children }: { firstName: string; children: React.ReactNode }) {
  const { userId, isLoaded, getToken } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    if (!isLoaded) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort('timeout'), 15000);
    let active = true;
    setLoading(true); setError(null); setData(null);
    async function load() {
      try {
        if (!userId) throw new Error('Your session has expired. Please sign in again.');
        // Refresh the short-lived Clerk token instead of depending on a stale
        // browser cookie after sleep or a long development session.
        const token = await getToken({ skipCache: true });
        if (!token) throw new Error('Your session has expired. Please sign in again.');
        const result = await getDashboard(controller.signal, token);
        if (active) setData(result);
      } catch (cause) {
        if (active) setError(controller.signal.aborted ? 'The connection took too long. Please try again.' : cause instanceof TypeError ? 'We could not reach the meeting service. Please try again shortly.' : cause instanceof Error ? cause.message : 'Please try again shortly.');
      } finally {
        window.clearTimeout(timeout);
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; window.clearTimeout(timeout); controller.abort(); };
  }, [userId, isLoaded, getToken, attempt]);
  // Aggregate dashboard metrics load on demand. RecordingList polls only its
  // visible pending recording jobs and refreshes these metrics after deletion.
  return <Context.Provider value={{ data, loading, error, retry, firstName }}>{children}</Context.Provider>;
}

export function useDashboard() {
  const value = useContext(Context);
  if (!value) throw new Error('Dashboard components require DashboardDataProvider.');
  return value;
}
