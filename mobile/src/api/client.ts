import { API_BASE_URL } from './config';
import { tokenStore } from './tokenStore';

export type FieldError = { field: string; message: string };

/** Error envelope from the backend: { error: { code, message, details } }. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: FieldError[] = [],
  ) {
    super(message);
  }
  /** Message for one form field, if the server reported one. */
  field(name: string) {
    return this.details.find((d) => d.field === name)?.message;
  }
}

const NETWORK_MESSAGE = 'Cannot reach SafaiRoute. Check your internet connection and try again.';

/** Headers that sign the request in (Bearer token), e.g. for loading a protected image. */
export async function authHeaders(): Promise<Record<string, string>> {
  const token = await tokenStore.get();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Calls the API. `body` is sent as JSON; `form` as multipart/form-data (file uploads), where
 * fetch sets the Content-Type with its boundary itself.
 */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; form?: FormData; auth?: boolean; /** Give up after this long (a hung request otherwise never ends). */ timeoutMs?: number } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (init.auth !== false) Object.assign(headers, await authHeaders());

  let res: Response;
  const abort = init.timeoutMs ? new AbortController() : undefined;
  const timer = abort ? setTimeout(() => abort.abort(), init.timeoutMs) : undefined;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.form ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
      signal: abort?.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    // Shown in the Metro terminal, so a failure inside the app (not the network) can be told apart.
    if (__DEV__) console.warn(`[api] ${init.method ?? 'GET'} ${path} failed before a response:`, e);
    throw new ApiError(0, abort?.signal.aborted ? 'TIMEOUT' : 'NETWORK', NETWORK_MESSAGE);
  }
  clearTimeout(timer);
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? (res.status >= 500 ? NETWORK_MESSAGE : 'Something went wrong.'), e?.details ?? []);
  }
  return data as T;
}
