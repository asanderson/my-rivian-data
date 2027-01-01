import { readVaultStatus } from './account-data.ts';
import type { VaultStatus } from './account-data.ts';
import { hostKind, nativeInvoke, NATIVE_ROUTES } from './host.ts';

export interface ApiResponse<T> {
  body: T;
  rawBody: string;
  status: number;
  durationMs: number;
}

export class ApiError extends Error {
  status: number;
  code: string;
  response?: ApiResponse<unknown>;
  constructor(status: number, code: string, message: string, response?: ApiResponse<unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.response = response;
  }
}

export type AppMode = 'demo' | 'live';
export interface LocalSession { csrf_token?: string; mode: AppMode; app_capability?: string; expires_in_seconds?: number }
const CAPABILITY_KEY = 'my-rivian-data-tab-capability';
let csrfToken: string | undefined;
let appCapability: string | undefined;
// This is an origin-bound local app capability, never a Rivian credential or token.
function savedCapability(): string | undefined {
  try { return window.sessionStorage?.getItem(CAPABILITY_KEY) ?? undefined; } catch { return undefined; }
}
export function clearSession(): void {
  csrfToken = undefined; appCapability = undefined;
  try { window.sessionStorage?.removeItem(CAPABILITY_KEY); } catch { /* Storage may be disabled. */ }
}

const MAX_REPLY_BYTES = 3 * 1_048_576;
const OVERSIZE_MESSAGE = 'The local service returned a response larger than the supported limit.';

async function boundedBody(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('The local service returned an empty response.');
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_REPLY_BYTES) {
        await reader.cancel();
        throw new Error(OVERSIZE_MESSAGE);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const merged = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(merged);
}

interface Reply { status: number; raw: string }

async function sendHttp(path: string, body: unknown, signal: AbortSignal): Promise<Reply> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal,
    headers: {
      ...(appCapability ? { 'X-App-Capability': appCapability } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json', ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}) }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, raw: response.status === 204 ? '' : await boundedBody(response) };
}

function abortable<T>(start: () => Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  const work = start();
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

// The mobile app has no local HTTP service. Each local route maps to one fixed
// native command; failures arrive as { status, code, message } in place of an
// HTTP status line, so callers see the same ApiError on every host.
async function sendNative(path: string, body: unknown, signal: AbortSignal): Promise<Reply> {
  const route = NATIVE_ROUTES[path];
  if (!route || route.body !== (body !== undefined)) throw new Error('This request is not available in the app.');
  let raw: string;
  try {
    const invoke = await nativeInvoke();
    raw = JSON.stringify(await abortable(() => invoke(route.command, route.body ? { body } : undefined), signal) ?? null);
  } catch (failure) {
    if (failure instanceof DOMException && failure.name === 'AbortError') throw failure;
    const row = failure as { status?: unknown; code?: unknown; message?: unknown } | null;
    if (row && typeof row === 'object' && typeof row.status === 'number' && typeof row.code === 'string' && typeof row.message === 'string') {
      return { status: row.status, raw: JSON.stringify({ error: { code: row.code, message: row.message } }) };
    }
    // Access-control refusals and bridge failures are not owner data. Keep them generic.
    return { status: 500, raw: JSON.stringify({ error: { code: 'request_failed', message: 'The app could not complete this request.' } }) };
  }
  if (new TextEncoder().encode(raw).byteLength > MAX_REPLY_BYTES) throw new Error(OVERSIZE_MESSAGE);
  return { status: 200, raw };
}

async function performRequest<T>(path: string, body: unknown, includeErrorResponse: boolean, signal?: AbortSignal): Promise<ApiResponse<T>> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 45_000);
  const started = performance.now();
  try {
    const combined = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
    const reply = await (hostKind() === 'android' ? sendNative : sendHttp)(path, body, combined);
    if (reply.status === 204) return { body: undefined as T, rawBody: '', status: 204, durationMs: Math.round(performance.now() - started) };
    const raw = reply.raw;
    let payload: unknown;
    try { payload = JSON.parse(raw); }
    catch { throw new Error('The local service returned an unreadable response. Relaunch the app and try again.'); }
    const details = { body: payload as T, rawBody: raw, status: reply.status, durationMs: Math.round(performance.now() - started) };
    if (reply.status < 200 || reply.status > 299) {
      const error = (payload as { error?: { code?: string; message?: string } })?.error;
      throw new ApiError(reply.status, error?.code ?? 'request_failed', error?.message ?? 'The local request could not be completed.', includeErrorResponse ? details : undefined);
    }
    return details;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('The local service took too long to respond. Check that the app is still running.');
    }
    throw error;
  } finally { window.clearTimeout(timer); }
}

/** Normal application requests do not retain raw error bodies. */
export async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return (await performRequest<T>(path, body, false, signal)).body;
}

/** Developer inspection of an explicitly requested local response; never includes headers. */
export async function requestWithDetails<T>(path: string, body?: unknown): Promise<ApiResponse<T>> {
  return performRequest<T>(path, body, true);
}

export async function startSession(bootstrapToken: string | null): Promise<LocalSession> {
  if (hostKind() === 'android') {
    // In-process commands need no launcher capability, cookie or CSRF token.
    clearSession();
    const session = await request<LocalSession>('/api/session');
    if (!['live', 'demo'].includes(session?.mode)) throw new Error('The app did not establish a supported session.');
    return session;
  }
  if (bootstrapToken) clearSession();
  else {
    appCapability = savedCapability();
    if (!appCapability) throw new Error('Relaunch My Rivian Data and use the page it opens.');
  }
  try {
    const session = bootstrapToken
      ? await request<LocalSession>('/api/bootstrap', { token: bootstrapToken })
      : await request<LocalSession>('/api/session');
    if (!session.csrf_token || !['live', 'demo'].includes(session.mode) || (bootstrapToken && !session.app_capability)) {
      throw new Error('The local service did not establish a supported session.');
    }
    csrfToken = session.csrf_token;
    appCapability = session.app_capability ?? appCapability;
    if (appCapability) {
      try { window.sessionStorage?.setItem(CAPABILITY_KEY, appCapability); } catch { /* Reload requires relaunch when storage is disabled. */ }
    }
    return session;
  } catch (error) { clearSession(); throw error; }
}

export interface AccountStatus { state: 'signed_out' | 'mfa_required' | 'authenticated'; channel?: string; vault?: VaultStatus; remembered_session_removed?: boolean; remember_problem?: boolean }
export function readAccountStatus(value: unknown): AccountStatus {
  if (!value || typeof value !== 'object' || !('state' in value) ||
      !['signed_out', 'mfa_required', 'authenticated'].includes(String(value.state))) {
    throw new Error('The account connection returned an unexpected response. Please try again.');
  }
  const row = value as Record<string, unknown>;
  if (row.channel !== undefined && row.channel !== null && (typeof row.channel !== 'string' || row.channel.length > 256) ||
      row.remembered_session_removed !== undefined && typeof row.remembered_session_removed !== 'boolean' ||
      row.remember_problem !== undefined && typeof row.remember_problem !== 'boolean') throw new Error('The account connection returned an unexpected response. Please try again.');
  return { state: row.state as AccountStatus['state'], ...(typeof row.channel === 'string' ? { channel: row.channel } : {}),
    ...(row.vault !== undefined ? { vault: readVaultStatus(row.vault) } : {}),
    ...(row.remembered_session_removed !== undefined ? { remembered_session_removed: row.remembered_session_removed as boolean } : {}),
    ...(row.remember_problem !== undefined ? { remember_problem: row.remember_problem as boolean } : {}) };
}

export function accountExpired(error: unknown): boolean {
  return error instanceof ApiError && ['account_auth_required', 'upstream_unauthorized', 'rivian_auth_required', 'not_authenticated'].includes(error.code);
}
