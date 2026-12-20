import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { ApiError } from '@/api/client';
import { reportsApi, type ApiReport } from '@/api/reports';

const REFRESH_MS = 15_000;

/**
 * Reports the office assigned to this collector that are still open (GET /reports returns only the
 * collector's own). Loaded on focus and every 15 s, like the route.
 */
export function useAssignedReports() {
  const [reports, setReports] = useState<ApiReport[]>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const items = await reportsApi.list();
      setReports(items.filter((r) => r.status === 'ASSIGNED'));
      setError(undefined);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load your assigned reports.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, REFRESH_MS);
      return () => clearInterval(timer);
    }, [load]),
  );

  return { reports, error };
}
