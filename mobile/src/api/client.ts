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
export async function api<T>(path: string, init: { method?: string; body?: unknown; form?: FormData; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (init.auth !== false) Object.assign(headers, await authHeaders());

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.form ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', NETWORK_MESSAGE);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? (res.status >= 500 ? NETWORK_MESSAGE : 'Something went wrong.'), e?.details ?? []);
  }
  return data as T;
}
