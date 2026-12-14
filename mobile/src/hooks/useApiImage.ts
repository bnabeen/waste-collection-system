import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { authHeaders } from '@/api/client';
import { apiUrl } from '@/api/reports';

type Source = { uri: string; headers?: Record<string, string> };

/**
 * An image source for a protected API path (report photos need the sign-in token).
 * Native: the image loader sends the Authorization header. Web: the browser can't add headers
 * to <img>, so the file is fetched and shown from a local blob: URL.
 */
export function useApiImage(path: string | undefined): Source | undefined {
  const [loaded, setLoaded] = useState<{ path: string; source: Source }>();

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    let objectUrl: string | undefined;
    (async () => {
      const headers = await authHeaders();
      if (Platform.OS !== 'web') {
        if (!cancelled) setLoaded({ path, source: { uri: apiUrl(path), headers } });
        return;
      }
      const res = await fetch(apiUrl(path), { headers }).catch(() => undefined);
      if (!res?.ok || cancelled) return;
      objectUrl = URL.createObjectURL(await res.blob());
      if (!cancelled) setLoaded({ path, source: { uri: objectUrl } });
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  return loaded && loaded.path === path ? loaded.source : undefined;
}
