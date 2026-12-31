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
    let active = true, pending = false;
    setLoading(true); setError(null); setData(null);
    async function load() {
      if (pending || !active) return;
      pending = true;
      try {
        if (!userId) throw new Error('Your session has expired. Please sign in again.');
        // Refresh the short-lived Clerk token instead of depending on a stale
        // browser cookie after sleep or a long development session.
        const token = await getToken({ skipCache: true });
        if (!token) throw new Error('Your session has expired. Please sign in again.');
        const result = await getDashboard(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]), token);
        if (active) { setData(result); setError(null); }
      } catch (cause) {
        if (active) setError(cause instanceof Error && cause.name === 'TimeoutError' ? 'The connection took too long. Please try again.' : cause instanceof TypeError ? 'We could not reach the meeting service. Please try again shortly.' : cause instanceof Error ? cause.message : 'Please try again shortly.');
      } finally {
        pending = false;
        if (active) setLoading(false);
      }
    }
    const refresh = () => { if (!document.hidden) void load(); };
    void load();
    const timer = setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('meetivox:recap-updated', refresh);
    return () => { active = false; clearInterval(timer); controller.abort(); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('meetivox:recap-updated', refresh); };
  }, [userId, isLoaded, getToken, attempt]);
  return <Context.Provider value={{ data, loading, error, retry, firstName }}>{children}</Context.Provider>;
}

export function useDashboard() {
  const value = useContext(Context);
  if (!value) throw new Error('Dashboard components require DashboardDataProvider.');
  return value;
}
