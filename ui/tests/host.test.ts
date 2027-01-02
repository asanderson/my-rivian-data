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

test('bridge failures other than cancellation stay generic', async () => {
  native(() => { throw new DOMException('internal detail', 'DataCloneError'); });
  await assert.rejects(request('/api/catalog'), (error: unknown) =>
    error instanceof ApiError && error.status === 500 && error.code === 'request_failed' && !error.message.includes('internal detail'));
});

test('a native failure must carry an error status', async () => {
  const failsAs = async (thrown: number, status: number, code: string) => {
    native(() => { throw { status: thrown, code: 'x', message: 'Native failure.' }; });
    await assert.rejects(request('/api/catalog'), (error: unknown) =>
      error instanceof ApiError && error.status === status && error.code === code, `status ${thrown}`);
  };
  for (const status of [200, 204, 399, 600, 400.5]) await failsAs(status, 500, 'request_failed');
  for (const status of [400, 599]) await failsAs(status, status, 'x');
});

test('unlisted paths and mismatched methods are never sent to native code', async () => {
  const calls = native(() => ({}));
  await assert.rejects(request('/api/bootstrap', { token: 'x' }), /not available in the app/);
  await assert.rejects(request('/api/token'), /not available in the app/);
  await assert.rejects(request('https://rivian.com/api/gql/gateway/graphql', { query: '{ a }' }), /not available in the app/);
  await assert.rejects(request('/api/catalog', {}), /not available in the app/);
  await assert.rejects(request('/api/execute'), /not available in the app/);
  // Names inherited from the object prototype are not routes.
  for (const path of ['constructor', '__proto__']) {
    await assert.rejects(request(path), /not available in the app/);
    await assert.rejects(request(path, {}), /not available in the app/);
  }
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

test('a cancelled view does not wait for a native reply', { timeout: 5000 }, async () => {
  let dispatched = () => {};
  const invoked = new Promise<void>(resolve => { dispatched = resolve; });
  const calls = native(() => { dispatched(); return new Promise(() => { /* never settles */ }); });
  const controller = new AbortController();
  const pending = request('/api/telemetry', undefined, controller.signal);
  await invoked;
  controller.abort();
  await assert.rejects(pending, /took too long to respond/);
  assert.deepEqual(calls.map(call => call.command), ['telemetry_snapshot']);
});

test('a request cancelled before dispatch never reaches native code', async () => {
  const calls = native(() => { throw new Error('late native failure'); });
  const unhandled: unknown[] = [];
  const record = (reason: unknown) => { unhandled.push(reason); };
  process.on('unhandledRejection', record);
  try {
    await assert.rejects(request('/api/telemetry', undefined, AbortSignal.abort()), /took too long to respond/);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(calls, []);
    assert.deepEqual(unhandled, []);
  } finally { process.off('unhandledRejection', record); }
});

test('an oversized native reply is refused', async () => {
  native(() => 'x'.repeat(3 * 1_048_576 + 1));
  await assert.rejects(request('/api/catalog'), /larger than the supported limit/);
});

test('the native reply limit counts bytes', async () => {
  native(() => 'é'.repeat(2 * 1_048_576));
  await assert.rejects(request('/api/catalog'), /larger than the supported limit/);
});

test('an oversized native failure is refused', async () => {
  native(() => { throw { status: 400, code: 'x', message: 'x'.repeat(3 * 1_048_576 + 1) }; });
  await assert.rejects(request('/api/catalog'), /larger than the supported limit/);
});

test('every local route the interface uses has exactly one native command', () => {
  const used = new Set<string>();
  for (const name of readdirSync(new URL('../src/', import.meta.url))) {
    if (!/\.tsx?$/.test(name) || name === 'host.ts') continue;
    const source = readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
    for (const match of source.matchAll(/'(\/api\/[a-z/]*)'/g)) used.add(match[1]);
  }
  assert.ok(used.size > 0);
  used.delete('/api/bootstrap'); // Desktop launcher exchange only.
  for (const path of used) assert.ok(NATIVE_ROUTES[path], `${path} has no native command`);
  const commands = Object.values(NATIVE_ROUTES).map(route => route.command);
  assert.equal(new Set(commands).size, commands.length);
});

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

test('native messages that describe the desktop launcher are worded for the mobile app', async () => {
  const { copy } = await import('../src/host.ts');
  const slow = 'The local service took too long to respond. Check that the app is still running.';
  const oversize = 'The local service returned a response larger than the supported limit.';
  assert.equal(copy('tooSlow'), slow);
  assert.equal(copy('oversize'), oversize);

  const launch = 'Launch the application again to establish a local session.';
  const sample = 'Rivian account access is unavailable in sample mode. Restart without --demo to sign in.';
  const failsWith = async (status: number, code: string, message: string, expected: string) => {
    native(() => { throw { status, code, message }; });
    await assert.rejects(request('/api/vehicles'), (error: unknown) =>
      error instanceof ApiError && error.status === status && error.code === code && error.message === expected);
  };
  await failsWith(401, 'session_required', launch, 'Your session has ended. Choose Open a new session to continue.');
  await failsWith(400, 'demo_mode', sample, 'Rivian account access is unavailable in sample mode. To sign in, open the app from its other icon, the one without (Sample) in its name.');
  await failsWith(401, 'account_auth_required', launch, launch);
  await failsWith(400, 'constructor', sample, sample);

  native(() => { throw { status: 401, code: 'session_required', message: launch }; });
  await assert.rejects(requestWithDetails('/api/execute', { operation_id: 'a', variables: {} }), (error: unknown) =>
    error instanceof ApiError && error.response?.rawBody ===
      '{"error":{"code":"session_required","message":"Your session has ended. Choose Open a new session to continue."}}');

  native(() => ({}));
  await assert.rejects(request('/api/catalog', undefined, AbortSignal.abort()), { message: 'The app took too long to respond. Try again.' });
  native(() => 'x'.repeat(3 * 1_048_576 + 1));
  await assert.rejects(request('/api/catalog'), { message: 'The app returned a response larger than the supported limit.' });

  Reflect.deleteProperty(globalThis, '__TAURI_INTERNALS__');
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'session_required', message: launch } }), { status: 401 });
  await assert.rejects(request('/api/vehicles'), (error: unknown) =>
    error instanceof ApiError && error.status === 401 && error.code === 'session_required' && error.message === launch);
});

test('the sample entry points to the account entry in words that hold for every launcher name', async () => {
  const { nativeMessage } = await import('../src/host.ts');
  native(() => null);
  const message = nativeMessage('demo_mode', '');
  // A development build and a release candidate have different names under their icons.
  const gradle = readFileSync(new URL('../../mobile/gen/android/app/build.gradle.kts', import.meta.url), 'utf8');
  const names = (placeholder: string) => [...(gradle.match(new RegExp(`"${placeholder}"\\] =\\s*(.+)`))?.[1] ?? '').matchAll(/"(My[^"]*)"/g)].map(match => match[1]);
  const account = names('appLabel'), sample = names('sampleLabel');
  assert.equal(account.length, 2);
  assert.equal(sample.length, 2);
  for (const name of [...account, ...sample]) assert.ok(!message.includes(name), name);
  assert.match(message, /the one without \(Sample\) in its name/);
  assert.ok(sample.every(name => name.includes('(Sample)')) && account.every(name => !name.includes('(Sample)')));
});

test('only the mobile app refuses an outdated WebView', async () => {
  const { showsWebViewNotice } = await import('../src/host.ts');
  const original = Object.getOwnPropertyDescriptor(AbortSignal, 'any')!;
  const removeAny = () => Object.defineProperty(AbortSignal, 'any', { configurable: true, writable: true, value: undefined });
  try {
    assert.equal(showsWebViewNotice(), false);
    removeAny();
    assert.equal(showsWebViewNotice(), false);
    native(() => null);
    assert.equal(showsWebViewNotice(), true);
    Object.defineProperty(AbortSignal, 'any', original);
    assert.equal(showsWebViewNotice(), false);
  } finally { Object.defineProperty(AbortSignal, 'any', original); }
});

test('desktop wording is exactly what it was before the mobile host existed', async () => {
  const { COPY, copy } = await import('../src/host.ts');
  const desktop = {
    expired: 'Your session has expired. Relaunch My Rivian Data to continue.',
    expiredAtStart: 'Your session has expired. Relaunch My Rivian Data and use the page it opens.',
    startFailed: 'We could not open your workspace. Keep the app running and try relaunching it.',
    ended: 'Relaunch My Rivian Data to open your workspace again.',
    closed: 'Relaunch My Rivian Data to open your workspace again.',
    closeFailed: 'The app did not confirm that it stopped. Stop it in its terminal, then relaunch My Rivian Data to open a fresh workspace.',
    endFailed: 'We could not end the session. Try again, or stop the app in its terminal.',
    disconnectFailed: 'We could not disconnect. Stop the app to clear your account session, or try again.',
    fatal: 'Close this page and relaunch My Rivian Data to start a fresh session.',
    retry: 'Close this page and relaunch My Rivian Data to try again.',
    storeEndRetry: 'Your workspace ended, but the protected credential store could not remove the saved sign-in. Unlock the credential store, relaunch the app, then choose End session again to remove the saved sign-in.',
    tooSlow: 'The local service took too long to respond. Check that the app is still running.',
    oversize: 'The local service returned a response larger than the supported limit.',
    sampleLoadFailed: 'Check that My Rivian Data is still running, then try again.',
  } as const;
  assert.deepEqual(Object.keys(COPY.desktop).sort(), Object.keys(desktop).sort());
  for (const key of Object.keys(desktop) as (keyof typeof desktop)[]) assert.equal(copy(key), desktop[key], key);
});

test('mobile wording never tells the owner to relaunch from a terminal or use the launch flag', async () => {
  const { COPY, copy } = await import('../src/host.ts');
  native(() => null);
  for (const key of Object.keys(COPY.desktop) as (keyof typeof COPY.desktop)[]) {
    assert.notEqual(copy(key), COPY.desktop[key], key);
    assert.doesNotMatch(copy(key), /terminal|--demo|this page|the page it opens|Keep the app running/i, key);
  }
});

// ---- Native command list ----

test('the interface route table and the native command list are the same set', () => {
  const listed = [...readFileSync(new URL('../../mobile/src/command_names.rs', import.meta.url), 'utf8').matchAll(/^\s+"([a-z_]+)",$/gm)].map(match => match[1]);
  assert.deepEqual(Object.values(NATIVE_ROUTES).map(route => route.command).sort(), [...listed].sort());
});

test('each route sends a body exactly when its native command takes one', () => {
  const source = readFileSync(new URL('../../mobile/src/commands.rs', import.meta.url), 'utf8');
  const commands = new Map([...source.matchAll(/#\[tauri::command\]\s*pub (?:async )?fn ([a-z_]+)(?:<[^(]*>)?\(([^)]*)\)/g)]
    .map(match => [match[1], /\bbody: Value\b/.test(match[2])]));
  // A command this pattern cannot read must fail the test, not drop out of it.
  assert.equal(commands.size, source.match(/^#\[tauri::command\]/gm)?.length);
  assert.deepEqual(
    Object.fromEntries(Object.values(NATIVE_ROUTES).map(route => [route.command, route.body])),
    Object.fromEntries(commands));
});
