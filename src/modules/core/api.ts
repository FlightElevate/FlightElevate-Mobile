import { Platform } from 'react-native';

import { API_URL } from '@/config';
import { getToken } from '@/modules/auth/token';

/**
 * One way to call the backend. The backend answers
 * { success, data, meta, errors: { message, details } }; Laravel validation errors answer
 * { message, errors: { field: [...] } }. Both become an ApiError.
 * status 0 means no connection (offline or server unreachable).
 */
export class ApiError extends Error {
  status: number;
  details: unknown;

  constructor(status: number, message: string, details: unknown = null) {
    super(message);
    this.status = status;
    this.details = details;
  }

  get code(): string | undefined {
    const d = this.details as { code?: unknown } | null;
    return d && typeof d === 'object' && typeof d.code === 'string' ? d.code : undefined;
  }

  get isOffline(): boolean {
    return this.status === 0;
  }
}

type Envelope<T> = {
  success?: boolean;
  data?: T;
  meta?: Record<string, unknown> | null;
  message?: string;
  errors?: { message?: string; details?: unknown } | Record<string, string[]> | null;
};

let unauthorizedHandler: (() => void) | null = null;

/** Called when the backend says the saved login is no longer valid (401). */
export function setUnauthorizedHandler(fn: (() => void) | null) {
  unauthorizedHandler = fn;
}

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  /** false for login: no token sent, and a 401 does not sign the user out. */
  auth?: boolean;
};

export async function api<T>(path: string, options: Options = {}): Promise<{ data: T; meta: Record<string, unknown> | null }> {
  const { method = 'GET', body, auth = true } = options;
  // X-Client-Platform: the backend uses it for the iOS-only checkout switch (PILOT_CHECKOUT_IOS).
  const headers: Record<string, string> = { Accept: 'application/json', 'X-Client-Platform': Platform.OS };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = await getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'No connection. Check your internet and try again.');
  }

  let json: Envelope<T> = {};
  try {
    json = (await res.json()) as Envelope<T>;
  } catch {
    // empty or non-JSON body
  }

  if (!res.ok || json.success === false) {
    if (res.status === 401 && auth) unauthorizedHandler?.();
    const errors = json.errors as { message?: string; details?: unknown } | null | undefined;
    const message = errors?.message ?? json.message ?? `Something went wrong (${res.status}).`;
    const details = errors && 'details' in errors ? errors.details : (json.errors ?? null);
    throw new ApiError(res.status, message, details);
  }

  return { data: json.data as T, meta: json.meta ?? null };
}

/** First field error from a validation answer, else the message. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    const d = e.details as Record<string, unknown> | null;
    if (d && typeof d === 'object') {
      for (const v of Object.values(d)) {
        if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
      }
    }
    return e.message;
  }
  return 'Something went wrong. Please try again.';
}
