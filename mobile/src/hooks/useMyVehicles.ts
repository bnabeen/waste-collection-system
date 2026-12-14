import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { ApiError } from '@/api/client';
import { trackingApi, type MyVehicles } from '@/api/tracking';

const REFRESH_MS = 5_000;

/** The vehicles serving the resident's ward, refreshed every 5 s while the screen is in view. */
export function useMyVehicles() {
  const [data, setData] = useState<MyVehicles>();
  const [error, setError] = useState<string>();

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const load = () =>
        trackingApi
          .myVehicles()
          .then((d) => {
            if (!cancelled) {
              setData(d);
              setError(undefined);
            }
          })
          .catch((e) => {
            if (!cancelled) setError(e instanceof ApiError ? e.message : 'Could not load the vehicle location.');
          });
      load();
      const timer = setInterval(load, REFRESH_MS);
      return () => {
        cancelled = true;
        clearInterval(timer);
      };
    }, []),
  );

  return { data, error };
}
