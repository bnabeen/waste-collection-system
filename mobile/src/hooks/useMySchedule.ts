import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { ApiError } from '@/api/client';
import { scheduleApi, type MySchedule } from '@/api/schedule';

const REFRESH_MS = 60_000;

/** The resident's pickup days for the next 14 days, reloaded on focus and every minute while in view. */
export function useMySchedule() {
  const [data, setData] = useState<MySchedule>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let cancelled = attempt < 0; // `attempt` changes on retry, which reloads
      const load = () =>
        scheduleApi
          .mine()
          .then((d) => {
            if (!cancelled) {
              setData(d);
              setError(undefined);
            }
          })
          .catch((e) => {
            if (!cancelled) setError(e instanceof ApiError ? e.message : 'Could not load your pickup days.');
          });
      load();
      const timer = setInterval(load, REFRESH_MS);
      return () => {
        cancelled = true;
        clearInterval(timer);
      };
    }, [attempt]),
  );

  return { data, error, retry: () => setAttempt((n) => n + 1) };
}
