import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { ApiError } from '@/api/client';
import type { DriverRoute } from '@/api/routes';
import { actions, useAppStore } from '@/store/appStore';

/** Staff can re-plan the route at any time (stage 5), so it is reloaded while a collector screen is in view. */
const REFRESH_MS = 15_000;

/** The collector's route from the store, loaded on focus and refreshed every 15 s. */
export function useMyRoute() {
  const route = useAppStore((s) => s.route);
  const error = useAppStore((s) => s.routeError);

  useFocusEffect(
    useCallback(() => {
      actions.loadRoute();
      const timer = setInterval(actions.loadRoute, REFRESH_MS);
      return () => clearInterval(timer);
    }, []),
  );

  return { route, error, loading: route === undefined && !error };
}

/**
 * Runs a driver action (start, arrive, complete, skip) and stores the route it returns. When the
 * route changed under the driver (re-planned, or the stop was already marked) it reloads the route
 * and reports the server's message, so the screen shows the current plan.
 */
export function useRouteAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = useCallback(async (action: () => Promise<DriverRoute>) => {
    setBusy(true);
    setError(undefined);
    try {
      actions.routeSaved(await action());
      return true;
    } catch (e) {
      const apiError = e instanceof ApiError ? e : null;
      setError(apiError?.message ?? 'Could not save. Try again.');
      if (apiError && (apiError.status === 404 || apiError.status === 409)) await actions.loadRoute();
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  return { run, busy, error, setError };
}
