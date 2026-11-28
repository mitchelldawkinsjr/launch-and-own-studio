import { useEffect, useState } from 'react';
import type { StateSnapshot } from '@laos/contracts';
import { fetchState, getToken } from './api';

export function useStudioState(pollMs = 1000): {
  state: StateSnapshot | null;
  error: string | null;
  refresh: () => Promise<void>;
} {
  const [state, setState] = useState<StateSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    if (!getToken()) {
      setError('Not authenticated');
      return;
    }
    try {
      const snap = await fetchState();
      setState(snap);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'state failed');
    }
  }

  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), pollMs);
    return () => clearInterval(id);
  }, [pollMs]);

  return { state, error, refresh };
}
