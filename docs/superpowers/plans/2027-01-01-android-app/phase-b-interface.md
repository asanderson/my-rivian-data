# Android App Phase B: Interface Transport Seam

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the existing React interface talk to either the desktop HTTP host or fixed in-process native commands, and adapt the few host-specific controls and messages.

**Architecture:** `ui/src/api.ts` keeps one `request()` entry point. `ui/src/host.ts` detects the host from the runtime and maps every local route to exactly one native command. Desktop requests are byte-for-byte unchanged. The Tauri bridge is a separate chunk that only the mobile app loads.

**Tech Stack:** Rust 1.101.0 (edition 2024), Tokio, Tauri 2.13, React 19 with TypeScript, Kotlin with the Android Gradle plugin, Node 24 build scripts, GitHub Actions.

**Spec:** [`docs/superpowers/specs/2027-01-01-android-app-design.md`](../../specs/2027-01-01-android-app-design.md) · **Index:** [`2027-01-01-android-app.md`](../2027-01-01-android-app.md)

> **Status: implemented.** Tasks 3 and 4 are done and reviewed. The committed code supersedes the code blocks in this file; do not copy from them. [As built](#as-built) lists what review changed.

## Global Constraints

- `AGENTS.md` applies to every task. Mobile links the native core into Tauri; never add an Axum server, loopback listener or local port to the app.
- Native Rust owns application authority and revalidates every operation. The interface and WASM validation never establish account or vehicle authority.
- No generic command: no URL, forwarded document, file path, shell, signing or token-read parameter. One fixed command per existing local route.
- Sample mode never accepts Rivian credentials, never opens the credential store and never contacts Rivian. The launcher entry fixes the mode for the process.
- Remembered sign-in is opt-in only, in Android Keystore-protected storage, with no plaintext or mock fallback. Never log secrets or persist passwords.
- Desktop behavior must not change: `crates/rivian-host/tests/security.rs` passes unmodified, and `node scripts/verify.mjs` plus both Chromium smoke suites pass.
- Versions: Rust 1.101.0 (`rust-toolchain.toml`), Node 24 or newer, Tauri 2.13.x with `@tauri-apps/api` 2.13.0 and `@tauri-apps/cli` 2.13.1, `android-native-keyring-store` 2.0, `keyring-core` 1.1. Do not move to Tauri 3.
- Android: application ID `org.myriviandata.app` (`.dev` suffix for development builds), minimum API 24, ABIs `arm64-v8a`, `armeabi-v7a`, `x86_64`, Android System WebView 116 or newer.
- `mobile/` is its own Cargo workspace and lock. `node scripts/check-mobile-lock.mjs` must pass whenever either lock changes.
- GPL-3.0-only for project code. Keep third-party notices for every newly locked package. Keep source and dependency locks; exclude build outputs.
- Claim nothing that was not run. Record unrun device, signing and live-account checks in `docs/STATUS.md`. Do not claim official affiliation, store availability or real-account verification.
- Label sample readings and missing data honestly; never infer health diagnostics from charge or incomplete telemetry.

---


This phase ships on its own: the desktop app is unchanged, and the same bundle is
ready for the Android host in Phase C.

**Verified on 2027-01-01** in the scratch copy: type checking passes, all 44
existing interface tests pass with 8 new ones, the bundle builds with the bridge
in its own 0.09 kB chunk, and both Chromium smoke suites pass on the desktop host.

## File structure

| File | Responsibility |
| --- | --- |
| `ui/src/host.ts` | Host detection, the route-to-command table, host-specific wording, capability checks |
| `ui/src/api.ts` | `sendHttp` (existing fetch path) and `sendNative` (fixed commands) behind the unchanged `request`, `requestWithDetails`, `startSession` |
| `ui/src/AboutPanel.tsx` | Version, source revision and notices for the installed mobile app |
| `ui/tests/host.test.ts` | Transport, session and wording tests for the mobile host |

### Task 3: Native transport behind the existing request API

**Files:**
- Create: `ui/src/host.ts`, `ui/tests/host.test.ts`
- Modify: `ui/src/api.ts`, `ui/package.json`, `ui/package-lock.json`
- Create: `docs/dependency-licenses/npm-tauri-apps-api-2.13.0/`; modify `docs/THIRD-PARTY-NOTICES.md`

**Interfaces:**
- Consumes: the native failure shape `{ status: number, code: string, message: string }` that `rivian_app::ServiceError` serializes to (Phase A), and command names that Phase C Task 5 registers.
- Produces:
  - `hostKind(): 'desktop' | 'android'` (`'android'` when `__TAURI_INTERNALS__` exists on `globalThis`)
  - `NATIVE_ROUTES: Readonly<Record<string, { command: string; body: boolean }>>` with 21 entries
  - `nativeInvoke(): Promise<(command, args?) => Promise<unknown>>`
  - Unchanged exports of `api.ts`. `LocalSession.csrf_token` becomes optional. On Android, `startSession()` ignores its argument and calls `/api/session` (command `local_session`). A body is sent as the single command argument `{ body }`.

- [x] **Step 1: Add the bridge package at an exact version**

Run: `npm install --prefix ui --save-exact @tauri-apps/api@2.13.0`
Expected: `ui/package.json` gains `"@tauri-apps/api": "2.13.0"` under `dependencies` and the lock file is updated.

- [x] **Step 2: Write the failing tests**

<details>
<summary><code>ui/tests/host.test.ts</code> (96 lines)</summary>

```ts
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { ApiError, clearSession, request, requestWithDetails, startSession } from '../src/api.ts';
import { hostKind, NATIVE_ROUTES } from '../src/host.ts';

Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true });
const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'sessionStorage', { value: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) }, configurable: true });

type Call = { command: string; args: Record<string, unknown> | undefined };
const realFetch = globalThis.fetch;
function native(reply: (call: Call) => unknown): Call[] {
  const calls: Call[] = [];
  Object.defineProperty(globalThis, '__TAURI_INTERNALS__', { configurable: true, value: {
    invoke: async (command: string, args?: Record<string, unknown>) => { const call = { command, args }; calls.push(call); return reply(call); },
  } });
  // The mobile app has no local HTTP service: any fetch is a defect.
  globalThis.fetch = async () => { throw new Error('fetch must not be used inside the mobile app'); };
  return calls;
}
afterEach(() => {
  Reflect.deleteProperty(globalThis, '__TAURI_INTERNALS__');
  globalThis.fetch = realFetch; storage.clear(); clearSession();
});

test('the host is decided by the runtime that loaded the interface', () => {
  assert.equal(hostKind(), 'desktop');
  native(() => null);
  assert.equal(hostKind(), 'android');
});

test('reads and writes become fixed native commands with the same JSON body', async () => {
  const calls = native(call => call.command === 'catalog' ? [{ id: 'vehicle-state' }] : { valid: true, issues: [] });
  assert.deepEqual(await request('/api/catalog'), [{ id: 'vehicle-state' }]);
  const body = { operation_id: 'vehicle-state', variables: { vehicle_id: 'demo-r1t-001' } };
  assert.deepEqual(await request('/api/validate', body), { valid: true, issues: [] });
  // The bridge supplies an empty argument object when a command takes none.
  assert.deepEqual(calls, [{ command: 'catalog', args: {} }, { command: 'validate', args: { body } }]);
  const detailed = await requestWithDetails('/api/execute', body);
  assert.equal(detailed.status, 200);
  assert.equal(detailed.rawBody, '{"valid":true,"issues":[]}');
});

test('native failures surface as the same ApiError the desktop host produces', async () => {
  native(() => { throw { status: 401, code: 'account_auth_required', message: 'Sign in to your Rivian account again.' }; });
  await assert.rejects(request('/api/vehicles'), (error: unknown) =>
    error instanceof ApiError && error.status === 401 && error.code === 'account_auth_required' && error.message === 'Sign in to your Rivian account again.');
  await assert.rejects(requestWithDetails('/api/execute', { operation_id: 'a', variables: {} }), (error: unknown) =>
    error instanceof ApiError && error.response?.status === 401 && error.response.rawBody.includes('account_auth_required'));
  native(() => { throw 'catalog not allowed. Command not found'; });
  await assert.rejects(request('/api/catalog'), (error: unknown) =>
    error instanceof ApiError && error.status === 500 && error.code === 'request_failed' && !error.message.includes('not allowed'));
});

test('unlisted paths and mismatched methods are never sent to native code', async () => {
  const calls = native(() => ({}));
  await assert.rejects(request('/api/bootstrap', { token: 'x' }), /not available in the app/);
  await assert.rejects(request('/api/token'), /not available in the app/);
  await assert.rejects(request('https://rivian.com/api/gql/gateway/graphql', { query: '{ a }' }), /not available in the app/);
  await assert.rejects(request('/api/catalog', {}), /not available in the app/);
  await assert.rejects(request('/api/execute'), /not available in the app/);
  assert.deepEqual(calls, []);
});

test('the mobile session needs no launcher capability and stores nothing in the page', async () => {
  const calls = native(() => ({ mode: 'live', expires_in_seconds: 28800 }));
  const session = await startSession('ignored-launcher-token');
  assert.equal(session.mode, 'live');
  assert.deepEqual(calls, [{ command: 'local_session', args: {} }]);
  assert.equal(storage.size, 0);
  native(() => ({ mode: 'other' }));
  await assert.rejects(startSession(null), /supported session/);
});

test('a cancelled view does not wait for a native reply', async () => {
  native(() => new Promise(() => { /* never settles */ }));
  const controller = new AbortController();
  const pending = request('/api/telemetry', undefined, controller.signal);
  controller.abort();
  await assert.rejects(pending, /took too long to respond/);
});

test('every local route the interface uses has exactly one native command', () => {
  const used = new Set<string>();
  for (const name of readdirSync(new URL('../src/', import.meta.url))) {
    if (!/\.tsx?$/.test(name) || name === 'host.ts') continue;
    const source = readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
    for (const match of source.matchAll(/'(\/api\/[a-z/]*)'/g)) used.add(match[1]);
  }
  used.delete('/api/bootstrap'); // Desktop launcher exchange only.
  used.delete('/api/account/'); // Prefix joined with 'otp' or 'login'.
  for (const path of used) assert.ok(NATIVE_ROUTES[path], `${path} has no native command`);
  const commands = Object.values(NATIVE_ROUTES).map(route => route.command);
  assert.equal(new Set(commands).size, commands.length);
});
```

</details>

- [x] **Step 3: Run the tests to verify they fail**

Run: `npm test --prefix ui`
Expected: FAIL. `tests/host.test.ts` cannot resolve `../src/host.ts`.

- [x] **Step 4: Add host detection and the route table**

<details>
<summary><code>ui/src/host.ts</code> (42 lines)</summary>

```ts
// Which native host serves this interface. The answer comes from the runtime
// that loaded the page, never from a request or stored value.
export type HostKind = 'desktop' | 'android';

export function hostKind(): HostKind {
  return '__TAURI_INTERNALS__' in globalThis ? 'android' : 'desktop';
}

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

/** The in-process bridge is loaded only inside the mobile app. */
export async function nativeInvoke(): Promise<Invoke> {
  return (await import('@tauri-apps/api/core')).invoke;
}

export interface NativeRoute { command: string; body: boolean }

// One fixed native command per local route. A path that is not listed here
// cannot be sent; there is no generic command and no URL parameter.
export const NATIVE_ROUTES: Readonly<Record<string, NativeRoute>> = Object.freeze({
  '/api/about': { command: 'about', body: false },
  '/api/session': { command: 'local_session', body: false },
  '/api/logout': { command: 'end_session', body: true },
  '/api/application/quit': { command: 'close_app', body: true },
  '/api/catalog': { command: 'catalog', body: false },
  '/api/vehicles': { command: 'vehicles', body: false },
  '/api/account': { command: 'account', body: false },
  '/api/account/vault': { command: 'account_vault', body: false },
  '/api/account/remember': { command: 'account_remember', body: true },
  '/api/account/login': { command: 'account_login', body: true },
  '/api/account/otp': { command: 'account_otp', body: true },
  '/api/account/otp/resend': { command: 'account_resend', body: true },
  '/api/account/logout': { command: 'account_logout', body: true },
  '/api/validate': { command: 'validate', body: true },
  '/api/execute': { command: 'execute', body: true },
  '/api/catalog/admit': { command: 'admit_document', body: true },
  '/api/commands/prepare': { command: 'prepare_command', body: true },
  '/api/commands/execute': { command: 'execute_command', body: true },
  '/api/telemetry': { command: 'telemetry_snapshot', body: false },
  '/api/telemetry/start': { command: 'telemetry_start', body: true },
  '/api/telemetry/stop': { command: 'telemetry_stop', body: true },
});
```

</details>

- [x] **Step 5: Split the request path into HTTP and native transports**

Apply this change to `ui/src/api.ts`. The HTTP branch is the previous code moved into `sendHttp`; error handling, limits and timeouts are shared.

<details>
<summary><code>git diff -- ui/src/api.ts</code> (125 lines)</summary>

```diff
diff --git a/ui/src/api.ts b/ui/src/api.ts
index d1911c7..e4cdb2d 100644
--- a/ui/src/api.ts
+++ b/ui/src/api.ts
@@ -1,5 +1,6 @@
 import { readVaultStatus } from './account-data.ts';
 import type { VaultStatus } from './account-data.ts';
+import { hostKind, nativeInvoke, NATIVE_ROUTES } from './host.ts';
 
 export interface ApiResponse<T> {
   body: T;
@@ -22,7 +23,7 @@ export class ApiError extends Error {
 }
 
 export type AppMode = 'demo' | 'live';
-export interface LocalSession { csrf_token: string; mode: AppMode; app_capability?: string; expires_in_seconds?: number }
+export interface LocalSession { csrf_token?: string; mode: AppMode; app_capability?: string; expires_in_seconds?: number }
 const CAPABILITY_KEY = 'my-rivian-data-tab-capability';
 let csrfToken: string | undefined;
 let appCapability: string | undefined;
@@ -58,32 +59,73 @@ async function boundedBody(response: Response): Promise<string> {
   return new TextDecoder().decode(merged);
 }
 
+interface Reply { status: number; raw: string }
+const MAX_REPLY_BYTES = 3 * 1_048_576;
+
+async function sendHttp(path: string, body: unknown, signal: AbortSignal): Promise<Reply> {
+  const response = await fetch(path, {
+    method: body === undefined ? 'GET' : 'POST',
+    credentials: 'same-origin',
+    cache: 'no-store',
+    redirect: 'error',
+    signal,
+    headers: {
+      ...(appCapability ? { 'X-App-Capability': appCapability } : {}),
+      ...(body === undefined ? {} : { 'Content-Type': 'application/json', ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}) }),
+    },
+    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
+  });
+  return { status: response.status, raw: response.status === 204 ? '' : await boundedBody(response) };
+}
+
+function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
+  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
+  return new Promise<T>((resolve, reject) => {
+    const stop = () => reject(new DOMException('Aborted', 'AbortError'));
+    signal.addEventListener('abort', stop, { once: true });
+    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
+  });
+}
+
+// The mobile app has no local HTTP service. Each local route maps to one fixed
+// native command; failures arrive as { status, code, message } in place of an
+// HTTP status line, so callers see the same ApiError on every host.
+async function sendNative(path: string, body: unknown, signal: AbortSignal): Promise<Reply> {
+  const route = NATIVE_ROUTES[path];
+  if (!route || route.body !== (body !== undefined)) throw new Error('This request is not available in the app.');
+  const invoke = await nativeInvoke();
+  let raw: string;
+  try {
+    raw = JSON.stringify(await abortable(invoke(route.command, route.body ? { body } : undefined), signal) ?? null);
+  } catch (failure) {
+    if (failure instanceof DOMException) throw failure;
+    const row = failure as { status?: unknown; code?: unknown; message?: unknown } | null;
+    if (row && typeof row === 'object' && typeof row.status === 'number' && typeof row.code === 'string' && typeof row.message === 'string') {
+      return { status: row.status, raw: JSON.stringify({ error: { code: row.code, message: row.message } }) };
+    }
+    // Access-control refusals and bridge failures are not owner data. Keep them generic.
+    return { status: 500, raw: JSON.stringify({ error: { code: 'request_failed', message: 'The app could not complete this request.' } }) };
+  }
+  if (raw.length > MAX_REPLY_BYTES) throw new Error('The local service returned a response larger than the supported limit.');
+  return { status: 200, raw };
+}
+
 async function performRequest<T>(path: string, body: unknown, includeErrorResponse: boolean, signal?: AbortSignal): Promise<ApiResponse<T>> {
   const controller = new AbortController();
   const timer = window.setTimeout(() => controller.abort(), 45_000);
   const started = performance.now();
   try {
-    const response = await fetch(path, {
-      method: body === undefined ? 'GET' : 'POST',
-      credentials: 'same-origin',
-      cache: 'no-store',
-      redirect: 'error',
-      signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
-      headers: {
-        ...(appCapability ? { 'X-App-Capability': appCapability } : {}),
-        ...(body === undefined ? {} : { 'Content-Type': 'application/json', ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}) }),
-      },
-      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
-    });
-    if (response.status === 204) return { body: undefined as T, rawBody: '', status: 204, durationMs: Math.round(performance.now() - started) };
-    const raw = await boundedBody(response);
+    const combined = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
+    const reply = await (hostKind() === 'android' ? sendNative : sendHttp)(path, body, combined);
+    if (reply.status === 204) return { body: undefined as T, rawBody: '', status: 204, durationMs: Math.round(performance.now() - started) };
+    const raw = reply.raw;
     let payload: unknown;
     try { payload = JSON.parse(raw); }
     catch { throw new Error('The local service returned an unreadable response. Relaunch the app and try again.'); }
-    const details = { body: payload as T, rawBody: raw, status: response.status, durationMs: Math.round(performance.now() - started) };
-    if (!response.ok) {
+    const details = { body: payload as T, rawBody: raw, status: reply.status, durationMs: Math.round(performance.now() - started) };
+    if (reply.status < 200 || reply.status > 299) {
       const error = (payload as { error?: { code?: string; message?: string } })?.error;
-      throw new ApiError(response.status, error?.code ?? 'request_failed', error?.message ?? 'The local request could not be completed.', includeErrorResponse ? details : undefined);
+      throw new ApiError(reply.status, error?.code ?? 'request_failed', error?.message ?? 'The local request could not be completed.', includeErrorResponse ? details : undefined);
     }
     return details;
   } catch (error) {
@@ -105,6 +147,13 @@ export async function requestWithDetails<T>(path: string, body?: unknown): Promi
 }
 
 export async function startSession(bootstrapToken: string | null): Promise<LocalSession> {
+  if (hostKind() === 'android') {
+    // In-process commands need no launcher capability, cookie or CSRF token.
+    clearSession();
+    const session = await request<LocalSession>('/api/session');
+    if (!['live', 'demo'].includes(session?.mode)) throw new Error('The app did not establish a supported session.');
+    return session;
+  }
   if (bootstrapToken) clearSession();
   else {
     appCapability = savedCapability();
```

</details>

- [x] **Step 6: Run the checks**

Run: `npm run typecheck --prefix ui && npm test --prefix ui`
Expected: `tsc --noEmit` prints no errors; the test summary shows `tests 51`, `pass 51`, `fail 0`.

- [x] **Step 7: Retain the bridge package notices**

```bash
mkdir -p docs/dependency-licenses/npm-tauri-apps-api-2.13.0
cp ui/node_modules/@tauri-apps/api/LICENSE-APACHE-2.0 ui/node_modules/@tauri-apps/api/LICENSE-MIT docs/dependency-licenses/npm-tauri-apps-api-2.13.0/
```

In `docs/THIRD-PARTY-NOTICES.md`, add this row after the last `npm: @rolldown/...` row:

```markdown
| npm: @tauri-apps/api | 2.13.0 | Apache-2.0 OR MIT | [files](dependency-licenses/npm-tauri-apps-api-2.13.0/) |
```

and replace the sentence `The bundled React/react-dom/scheduler runtime notices are included.` with `The bundled React/react-dom/scheduler runtime and Tauri API bridge notices are included.`

- [x] **Step 8: Confirm the desktop app is unchanged**

Run: `node scripts/verify.mjs && npm run test:browser --prefix ui`
Expected: `Build and verification passed on this host.` and two `PASS:` lines. `ui/dist/assets/` contains a small `core-*.js` chunk that the desktop page never requests.

- [x] **Step 9: Commit**

```bash
git add ui/package.json ui/package-lock.json ui/src/host.ts ui/src/api.ts ui/tests/host.test.ts docs/THIRD-PARTY-NOTICES.md docs/dependency-licenses/npm-tauri-apps-api-2.13.0
git commit -m "Route interface requests through HTTP or fixed native commands"
```

### Task 4: Host-specific wording and controls

**Files:**
- Modify: `ui/src/host.ts`, `ui/src/main.tsx`, `ui/src/OwnerView.tsx`, `ui/src/useTelemetry.ts`, `ui/tests/host.test.ts`
- Create: `ui/src/AboutPanel.tsx`

**Interfaces:**
- Consumes: `hostKind()` and `request()` from Task 3; the `about` command reply `{ version, source_revision, license, notices }` from Phase C Task 5.
- Produces:
  - `copy(key: CopyKey): string` with keys `expired`, `expiredAtStart`, `startFailed`, `ended`, `closeFailed`, `endFailed`, `disconnectFailed`, `fatal`, `retry`, `storeEndRetry`. Desktop strings are the existing strings, unchanged.
  - `interfaceSupported(): boolean`; `stopsLiveUpdatesWhenHidden(): boolean`
  - `<AboutPanel />`, rendered only on Android
  - On Android, ended, expired and failed-start screens show **Open a new session**, which reloads the interface so `local_session` opens a fresh session.

- [x] **Step 1: Write the failing test**

Append to `ui/tests/host.test.ts`:

<details>
<summary><code>ui/tests/host.test.ts (append)</code> (12 lines)</summary>

```ts
// ---- Android presentation ----
test('recovery wording and foreground-only live updates follow the host', async () => {
  const { copy, interfaceSupported, stopsLiveUpdatesWhenHidden } = await import('../src/host.ts');
  assert.equal(copy('expired'), 'Your session has expired. Relaunch My Rivian Data to continue.');
  assert.equal(stopsLiveUpdatesWhenHidden(), false);
  assert.equal(interfaceSupported(), true);
  native(() => null);
  assert.equal(copy('expired'), 'Your session has expired. Choose Open a new session to continue.');
  assert.doesNotMatch(copy('closeFailed'), /terminal/);
  assert.doesNotMatch(copy('endFailed'), /terminal/);
  assert.equal(stopsLiveUpdatesWhenHidden(), true);
});
```

</details>

- [x] **Step 2: Run the test to verify it fails**

Run: `npm test --prefix ui`
Expected: FAIL in `recovery wording and foreground-only live updates follow the host`: `copy is not a function`.

- [x] **Step 3: Add the host-specific wording and checks**

Append to `ui/src/host.ts`:

<details>
<summary><code>ui/src/host.ts (append)</code> (38 lines)</summary>

```ts
// Recovery wording differs by host: the desktop app is relaunched from its
// executable; the Android app opens a new local session in place.
const COPY = {
  desktop: {
    expired: 'Your session has expired. Relaunch My Rivian Data to continue.',
    expiredAtStart: 'Your session has expired. Relaunch My Rivian Data and use the page it opens.',
    startFailed: 'We could not open your workspace. Keep the app running and try relaunching it.',
    ended: 'Relaunch My Rivian Data to open your workspace again.',
    closeFailed: 'The app did not confirm that it stopped. Stop it in its terminal, then relaunch My Rivian Data to open a fresh workspace.',
    endFailed: 'We could not end the session. Try again, or stop the app in its terminal.',
    disconnectFailed: 'We could not disconnect. Stop the app to clear your account session, or try again.',
    fatal: 'Close this page and relaunch My Rivian Data to start a fresh session.',
    retry: 'Close this page and relaunch My Rivian Data to try again.',
    storeEndRetry: 'Your workspace ended, but the protected credential store could not remove the saved sign-in. Unlock the credential store, relaunch the app, then choose End session again to remove the saved sign-in.',
  },
  android: {
    expired: 'Your session has expired. Choose Open a new session to continue.',
    expiredAtStart: 'Your session has expired. Choose Open a new session to continue.',
    startFailed: 'We could not open your workspace. Choose Open a new session, or close and reopen the app.',
    ended: 'Choose Open a new session to use the app again.',
    closeFailed: 'The app did not confirm that it closed. Swipe it away from recent apps, then open it again.',
    endFailed: 'We could not end the session. Try again, or swipe the app away from recent apps.',
    disconnectFailed: 'We could not disconnect. Close the app to clear your account session, or try again.',
    fatal: 'Close and reopen My Rivian Data to start a fresh session.',
    retry: 'Close and reopen My Rivian Data to try again.',
    storeEndRetry: 'Your workspace ended, but the protected credential store could not remove the saved sign-in. Unlock the device, open a new session, then choose End session again to remove the saved sign-in.',
  },
} as const;
export type CopyKey = keyof typeof COPY.desktop;
export function copy(key: CopyKey): string { return COPY[hostKind()][key]; }

/** The interface needs WebAssembly and combined abort signals (Android System WebView 116 or newer). */
export function interfaceSupported(): boolean {
  return typeof WebAssembly === 'object' && typeof AbortSignal === 'function' && typeof AbortSignal.any === 'function';
}

/** Live updates are foreground-only inside the mobile app. */
export function stopsLiveUpdatesWhenHidden(): boolean { return hostKind() === 'android'; }
```

</details>

- [x] **Step 4: Add the About panel**

<details>
<summary><code>ui/src/AboutPanel.tsx</code> (31 lines)</summary>

```tsx
import { useState } from 'react';
import { request } from './api';

interface About { version: string; source_revision: string; license: string; notices: string }
function readAbout(value: unknown): About {
  const row = value as Partial<About> | null;
  if (!row || typeof row.version !== 'string' || row.version.length > 40 || typeof row.source_revision !== 'string' || row.source_revision.length > 80 ||
      typeof row.license !== 'string' || row.license.length > 80 || typeof row.notices !== 'string' || row.notices.length > 262_144) {
    throw new Error('App information could not be read.');
  }
  return { version: row.version, source_revision: row.source_revision, license: row.license, notices: row.notices };
}

/** Version, source revision and third-party notices for the installed mobile app. */
export function AboutPanel() {
  const [about, setAbout] = useState<About | null>(null);
  const [problem, setProblem] = useState('');
  async function load(open: boolean) {
    if (!open || about) return;
    try { setAbout(readAbout(await request('/api/about'))); setProblem(''); }
    catch { setProblem('App information is unavailable.'); }
  }
  return <details className="developer-request-preview" onToggle={event => void load(event.currentTarget.open)}>
    <summary>About and licenses</summary>
    {problem && <p role="alert">{problem}</p>}
    {about && <>
      <p>My Rivian Data {about.version} · source revision {about.source_revision} · {about.license}. Independent community project, not affiliated with Rivian.</p>
      <pre className="developer-stream-json" tabIndex={0}>{about.notices}</pre>
    </>}
  </details>;
}
```

</details>

- [x] **Step 5: Use the wording, the new-session control, the version check and foreground-only live updates**

<details>
<summary><code>git diff -- ui/src/main.tsx ui/src/OwnerView.tsx ui/src/useTelemetry.ts</code> (136 lines)</summary>

```diff
diff --git a/ui/src/OwnerView.tsx b/ui/src/OwnerView.tsx
index d219524..a24e223 100644
--- a/ui/src/OwnerView.tsx
+++ b/ui/src/OwnerView.tsx
@@ -1,4 +1,5 @@
 import { useEffect, useRef, useState } from 'react';
+import { copy } from './host';
 import type { ReactNode } from 'react';
 import { accountExpired, ApiError } from './api';
 import type { AppMode } from './api';
@@ -155,7 +156,7 @@ export function OwnerView({ mode, area, vehicles, vehicleId, onSelectVehicle, on
     <header className="owner-heading"><p className="owner-kicker">{area === 'overview' ? 'MADE FOR OWNERS' : `${vehicle?.name ?? 'Your vehicle'}${mode === 'demo' ? ' · SAMPLE DATA' : ''}`}</p><h1>{areaCopy[area][0]}</h1><p>{areaCopy[area][1]}</p>{vehicle && <button className="button button-secondary owner-refresh" type="button" disabled={!active || wasmState !== 'ready'} onClick={() => setAttempt(value => value + 1)}>Refresh data</button>}</header>
     {area === 'overview' && <section className="owner-vehicle-picker" aria-label={mode === 'demo' ? 'Your sample vehicles' : 'Your vehicles'}>{vehicles.map(item => <button key={item.id} className={`owner-vehicle-choice ${item.id === vehicleId ? 'selected' : ''}`} type="button" aria-pressed={item.id === vehicleId} onClick={() => onSelectVehicle(item.id)}><Icon name="car" /><span><strong>{item.name}</strong><small>{[item.model_year, item.model, mode === 'demo' ? 'Sample vehicle' : null].filter(Boolean).join(' · ')}</small></span>{item.id === vehicleId && <Icon name="check" />}</button>)}</section>}
     {mode === 'live' && vehicle && <LiveUpdates live={live} />}
-    {!vehicle ? <div className="owner-load-state" role="status"><Icon name="car" /><h2>No vehicle selected</h2><p>Choose a vehicle to explore its information.</p></div> : wasmState === 'failed' ? <div className="owner-load-state" role="alert"><Icon name="alert" /><h2>Vehicle information is unavailable</h2><p>Close this page and relaunch My Rivian Data to try again.</p></div> : active?.failed ? <div className="owner-load-state" role="alert"><Icon name="alert" /><h2>{mode === 'demo' ? 'We could not load this sample' : 'We could not load this information'}</h2><p>{mode === 'demo' ? 'Check that My Rivian Data is still running, then try again.' : active.failed}</p><button className="button button-secondary" type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button></div> : !active?.data ? <div className="owner-load-state" role="status"><Icon name="clock" /><h2>{mode === 'demo' ? 'Loading sample information…' : 'Loading your vehicle information…'}</h2><p>Getting the available readings for {vehicle.name}.</p></div> : <div className="owner-data" aria-label={`${vehicle.name}${mode === 'demo' ? ' sample' : ''} information`}>
+    {!vehicle ? <div className="owner-load-state" role="status"><Icon name="car" /><h2>No vehicle selected</h2><p>Choose a vehicle to explore its information.</p></div> : wasmState === 'failed' ? <div className="owner-load-state" role="alert"><Icon name="alert" /><h2>Vehicle information is unavailable</h2><p>{copy('retry')}</p></div> : active?.failed ? <div className="owner-load-state" role="alert"><Icon name="alert" /><h2>{mode === 'demo' ? 'We could not load this sample' : 'We could not load this information'}</h2><p>{mode === 'demo' ? 'Check that My Rivian Data is still running, then try again.' : active.failed}</p><button className="button button-secondary" type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button></div> : !active?.data ? <div className="owner-load-state" role="status"><Icon name="clock" /><h2>{mode === 'demo' ? 'Loading sample information…' : 'Loading your vehicle information…'}</h2><p>Getting the available readings for {vehicle.name}.</p></div> : <div className="owner-data" aria-label={`${vehicle.name}${mode === 'demo' ? ' sample' : ''} information`}>
       {area === 'overview' && display?.kind === 'vehicle' && <VehicleSummary mode={mode} {...display} onNavigate={onNavigate} />}
       {area === 'charging' && display?.kind === 'charging' && <ChargingView mode={mode} data={display} />}
       {area === 'health' && display?.kind === 'vehicle' && <HealthView mode={mode} {...display} readings={readings} />}
diff --git a/ui/src/main.tsx b/ui/src/main.tsx
index 46a7664..7d551aa 100644
--- a/ui/src/main.tsx
+++ b/ui/src/main.tsx
@@ -2,6 +2,8 @@ import { Component, useEffect, useRef, useState } from 'react';
 import type { ErrorInfo, ReactNode } from 'react';
 import { createRoot } from 'react-dom/client';
 import { accountExpired, ApiError, clearSession, readAccountStatus, request, startSession } from './api';
+import { AboutPanel } from './AboutPanel';
+import { copy, hostKind, interfaceSupported } from './host';
 import type { AppMode, AccountStatus } from './api';
 import { AccountView } from './AccountView';
 import type { Operation, Vehicle, WasmModule } from './domain';
@@ -35,7 +37,7 @@ class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean
   static getDerivedStateFromError() { return { failed: true }; }
   componentDidCatch(_error: Error, _info: ErrorInfo) { /* Do not log data or session material. */ }
   render() {
-    if (this.state.failed) return <main className="fatal"><Icon name="alert" /><h1>The app could not continue.</h1><p>Close this page and relaunch My Rivian Data to start a fresh session.</p></main>;
+    if (this.state.failed) return <main className="fatal"><Icon name="alert" /><h1>The app could not continue.</h1><p>{copy('fatal')}</p></main>;
     return this.props.children;
   }
 }
@@ -98,8 +100,8 @@ function App() {
         if (active) {
           setSession('error');
           setSessionError(error instanceof ApiError && error.status === 401
-            ? 'Your session has expired. Relaunch My Rivian Data and use the page it opens.'
-            : 'We could not open your workspace. Keep the app running and try relaunching it.');
+            ? copy('expiredAtStart')
+            : copy('startFailed'));
         }
       }
     })();
@@ -109,7 +111,7 @@ function App() {
   function expireSession() {
     sessionOpen.current = false; accountEpoch.current += 1;
     clearSession(); setVehicles([]); setOperations([]); setVehicleId(''); setSession('error');
-    setSessionError('Your session has expired. Relaunch My Rivian Data to continue.');
+    setSessionError(copy('expired'));
   }
 
   async function accountChanged(status: AccountStatus) {
@@ -148,7 +150,7 @@ function App() {
     catch (error) {
       if (!sessionOpen.current || epoch !== accountEpoch.current) return;
       if (error instanceof ApiError && error.status === 401) expireSession();
-      else setSessionError('We could not disconnect. Stop the app to clear your account session, or try again.');
+      else setSessionError(copy('disconnectFailed'));
     } finally { if (sessionOpen.current && epoch === accountEpoch.current) setGarageLoading(false); }
   }
 
@@ -164,12 +166,12 @@ function App() {
     setSession('ending'); setSessionError('');
     try {
       const ended = await request<{ remembered_session_removed?: boolean }>(closeApp ? '/api/application/quit' : '/api/logout', {});
-      if (!closeApp && ended?.remembered_session_removed === false) setSessionError('Your workspace ended, but the protected credential store could not remove the saved sign-in. Unlock the credential store, relaunch the app, then choose End session again to remove the saved sign-in.');
+      if (!closeApp && ended?.remembered_session_removed === false) setSessionError(copy('storeEndRetry'));
       clearSession(); setVehicles([]); setOperations([]); setVehicleId(''); setSession(closeApp ? 'closed' : 'ended');
     } catch (error) {
       if (error instanceof ApiError && error.status === 401) expireSession();
-      else if (closeApp) { clearSession(); setVehicles([]); setOperations([]); setVehicleId(''); setSession('close_error'); setSessionError('The app did not confirm that it stopped. Stop it in its terminal, then relaunch My Rivian Data to open a fresh workspace.'); }
-      else { sessionOpen.current = true; setGarageLoading(false); setSession('ready'); setSessionError('We could not end the session. Try again, or stop the app in its terminal.'); }
+      else if (closeApp) { clearSession(); setVehicles([]); setOperations([]); setVehicleId(''); setSession('close_error'); setSessionError(copy('closeFailed')); }
+      else { sessionOpen.current = true; setGarageLoading(false); setSession('ready'); setSessionError(copy('endFailed')); }
     }
   }
 
@@ -188,7 +190,7 @@ function App() {
     <div className="main-shell">
       <header className="topbar"><div className="breadcrumb"><span>{view === 'developer' ? 'Developer tools' : 'Your workspace'}</span><span aria-hidden="true">/</span><strong>{viewLabel}</strong></div><div className="topbar-actions">{ready && vehicles.length > 0 && <div className="vehicle-picker"><label htmlFor="vehicle-select">Vehicle</label><select id="vehicle-select" value={vehicleId} onChange={event => setVehicleId(event.target.value)}>{vehicles.map(vehicle => <option key={vehicle.id} value={vehicle.id}>{vehicle.name}</option>)}</select></div>}{ready && <button className="end-session" onClick={() => void logout()}><Icon name="out" /><span>End session</span></button>}{ready && <button className="end-session close-app" onClick={() => void logout(true)}>Close app</button>}</div></header>
       <main id="main" tabIndex={-1}>
-        {!ready ? <section className="session-panel" aria-live="polite"><Icon name={session === 'loading' || session === 'ending' ? 'leaf' : 'lock'} /><p className="eyebrow">MY RIVIAN DATA</p><h1>{session === 'loading' ? 'Opening your workspace…' : session === 'ending' ? 'Ending your session…' : session === 'close_error' ? 'Close could not be confirmed.' : session === 'closed' ? 'The app has closed.' : session === 'ended' ? 'Your session has ended.' : 'Open a fresh session.'}</h1><p>{session === 'loading' ? 'Connecting to the app on this device.' : session === 'ending' ? 'Closing your workspace.' : session === 'closed' || session === 'ended' ? 'Relaunch My Rivian Data to open your workspace again.' : sessionError}</p>{sessionError && (session === 'ended' || session === 'closed') && <p role="alert">{sessionError}</p>}<p className="muted">{mode === 'demo' ? 'No Rivian account is connected. This demo uses made-up vehicles and data.' : 'Account information stays in the app on this device until you disconnect or stop it.'}</p></section> : <>
+        {!ready ? <section className="session-panel" aria-live="polite"><Icon name={session === 'loading' || session === 'ending' ? 'leaf' : 'lock'} /><p className="eyebrow">MY RIVIAN DATA</p><h1>{session === 'loading' ? 'Opening your workspace…' : session === 'ending' ? 'Ending your session…' : session === 'close_error' ? 'Close could not be confirmed.' : session === 'closed' ? 'The app has closed.' : session === 'ended' ? 'Your session has ended.' : 'Open a fresh session.'}</h1><p>{session === 'loading' ? 'Connecting to the app on this device.' : session === 'ending' ? 'Closing your workspace.' : session === 'closed' || session === 'ended' ? copy('ended') : sessionError}</p>{sessionError && (session === 'ended' || session === 'closed') && <p role="alert">{sessionError}</p>}{hostKind() === 'android' && (session === 'ended' || session === 'error' || session === 'close_error') && <button className="button button-primary" type="button" onClick={() => window.location.reload()}>Open a new session</button>}<p className="muted">{mode === 'demo' ? 'No Rivian account is connected. This demo uses made-up vehicles and data.' : 'Account information stays in the app on this device until you disconnect or stop it.'}</p></section> : <>
           {mode === 'demo' && <div className="demo-notice"><Icon name="shield" /><p><strong>Offline demo</strong> Sample vehicles and data only. No account is connected, and nothing here can change your vehicle.</p></div>}
           {sessionError && <p className="error-message" role="alert">{sessionError}</p>}
           {mode === 'live' && account.state !== 'authenticated' ? <AccountView key={accountRevision} account={account} onChanged={accountChanged} onSessionExpired={expireSession} /> : <>
@@ -199,10 +201,13 @@ function App() {
               : <OwnerView key={accountRevision} mode={mode} area={view} vehicles={vehicles} vehicleId={vehicleId} onSelectVehicle={setVehicleId} onNavigate={navigate} wasm={wasm} wasmState={wasmState} onSessionExpired={expireSession} onAccountExpired={accountRequired} live={live} />}
           </>}
           <footer className="page-footer"><span><Icon name="lock" />On your device · {mode === 'demo' ? 'Sample data only' : 'Your Rivian data'}</span><span>My Rivian Data is an independent, unofficial project.</span></footer>
+          {hostKind() === 'android' && <AboutPanel />}
         </>}
       </main>
     </div>
   </div>;
 }
 
-createRoot(document.getElementById('root')!).render(<ErrorBoundary><App /></ErrorBoundary>);
+createRoot(document.getElementById('root')!).render(interfaceSupported()
+  ? <ErrorBoundary><App /></ErrorBoundary>
+  : <main className="fatal"><Icon name="alert" /><h1>This device needs a newer system WebView.</h1><p>Update Android System WebView (or Chrome) from your app store, then open My Rivian Data again.</p></main>);
diff --git a/ui/src/useTelemetry.ts b/ui/src/useTelemetry.ts
index a490f1a..5acd81c 100644
--- a/ui/src/useTelemetry.ts
+++ b/ui/src/useTelemetry.ts
@@ -1,5 +1,6 @@
 import { useEffect, useRef, useState } from 'react';
 import { ApiError, request } from './api';
+import { stopsLiveUpdatesWhenHidden } from './host';
 import { createTelemetryPoller, readTelemetrySnapshot, telemetryAuthenticationExpired } from './telemetry';
 import type { TelemetrySnapshot } from './telemetry';
 
@@ -21,6 +22,14 @@ export function useTelemetry(vehicleId: string, accountKey: number, eligible: bo
   const key = `${accountKey}:${vehicleId}:${eligible}:${enabled}`;
   const active = loaded?.key === key ? loaded : null;
   useEffect(() => { setEnabled(false); }, [accountKey]);
+  // Inside the mobile app, leaving the foreground ends live updates; the
+  // owner starts them again on return. The native core stops the stream too.
+  useEffect(() => {
+    if (!stopsLiveUpdatesWhenHidden()) return;
+    const stop = () => { if (document.visibilityState === 'hidden') setEnabled(false); };
+    document.addEventListener('visibilitychange', stop);
+    return () => document.removeEventListener('visibilitychange', stop);
+  }, []);
   useEffect(() => {
     if (!eligible || !enabled || !vehicleId) return;
     let closed = false;
```

</details>

- [x] **Step 6: Run the checks**

Run: `npm run typecheck --prefix ui && npm test --prefix ui && node scripts/verify.mjs && npm run test:browser --prefix ui`
Expected: test summary `tests 52`, `pass 52`, `fail 0`; `Build and verification passed on this host.`; two `PASS:` lines. The desktop wording is unchanged, so the smoke suites need no edits.

- [x] **Step 7: Commit**

```bash
git add ui/src ui/tests/host.test.ts
git commit -m "Adapt recovery wording, session reopening and live updates to the host"
```

---

## As built

Tasks 3 and 4 were implemented on 2027-01-01 with a fresh subagent per task, a
review after each task and a review of the whole phase. The code blocks above
are the plan as first written. The committed code differs from them as follows.

**Defects in the plan's code, found by the task reviews:**

- A request that was already cancelled was still sent to native code, and its
  failure could go unhandled. `abortable` now takes a function that starts the
  work, and the bridge import goes through it too, so nothing is loaded or
  dispatched once the request is cancelled or timed out.
- The outdated-WebView notice was shown on every host, so a desktop browser
  without `AbortSignal.any` would have lost the app. It is now shown only inside
  the mobile app (`showsWebViewNotice()`).

**Hardening of the native path:**

- Only a cancellation passes through unchanged; any other bridge failure becomes
  the generic `request_failed` reply. A failure counts as a service error only
  when its status is an integer from 400 to 599.
- The reply limit is measured in UTF-8 bytes, as on desktop, and covers failures
  as well as successes.
- The route table is read with an own-property check.

**Wording beyond the plan's table:**

- Keys `closed`, `sampleLoadFailed`, `tooSlow` and `oversize`.
- `nativeMessage()` words the native `session_required` and `demo_mode` messages
  for the mobile app (left for this task by the Phase A reviews). Desktop shows
  the native messages unchanged.

**Tests:**

- The interface has 62 tests, not the 52 in Task 4, Step 6. They include
  one that locks every desktop string and the key set, one that keeps desktop
  launch instructions out of the mobile wording, and cancellation before and
  after dispatch.
- The sign-in paths in `AccountView.tsx` are whole literals, so the route test
  covers them.
- Both Chromium smoke suites now also assert that the desktop page shows no
  Open a new session button and no About panel, and requests exactly one script
  under `/assets/`.

**Also in this phase:** the macOS package check retries `hdiutil attach`, as the
packaging step already retried `hdiutil create`. CI hit that intermittent
refusal on this branch; the change is unrelated to the interface.

**Not covered by any automated test:** the About panel, the Open a new session
control, the WebView notice as rendered, and the listener that stops live
updates when the page is hidden. None of this phase has run inside an Android
WebView or on a device.

**Verification:** recorded in [`docs/STATUS.md`](../../../STATUS.md) under
"Interface transport seam".
