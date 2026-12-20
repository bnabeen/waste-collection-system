import { useFocusEffect } from 'expo-router';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

import { useLocationSharing, type SharingState } from '@/hooks/useLocationSharing';

type RouteSharing = { sharing: SharingState & { askForPrecise: () => Promise<void> }; paused: boolean; setPaused: (paused: boolean) => void };
const Context = createContext<RouteSharing | null>(null);

/**
 * Shares the collector's location while the Route tab is open, including its stop, confirm and
 * problem screens (supervisor suggestion S-2). Leaving the tab or pausing stops it.
 */
export function RouteSharingProvider({ children }: { children: ReactNode }) {
  const [focused, setFocused] = useState(false);
  const [paused, setPaused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const sharing = useLocationSharing(focused && !paused);
  return <Context.Provider value={{ sharing, paused, setPaused }}>{children}</Context.Provider>;
}

export function useRouteSharing() {
  const value = useContext(Context);
  if (!value) throw new Error('useRouteSharing must be used inside the collector route stack.');
  return value;
}
