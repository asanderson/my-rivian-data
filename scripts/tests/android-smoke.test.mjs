import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { acceptedRevisions, centreOf, containsText, findApk, hasText, packageFacts, parseBadging, parseScreen, readsAcross, relevantLog,
  smokeOptions, visibleText, webViewProvider } from '../lib/android-smoke.mjs';
import { root } from '../lib/process.mjs';

// None of the device output below was captured from a device: these formats come
// from knowledge of Android and its tools. If the first CI run reads something
// differently, compare these fixtures with the files in its diagnostics.

const id = 'org.myriviandata.app.dev';

// `uiautomator dump`: one <node> per view, attributes always double-quoted.
const node = (attributes, inner = '') => {
  const row = { index: '0', text: '', 'resource-id': '', class: 'android.view.View', package: id, 'content-desc': '', checkable: 'false',
    clickable: 'false', enabled: 'true', password: 'false', bounds: '[0,0][1080,2400]', ...attributes };
  return `<node ${Object.entries(row).map(([name, value]) => `${name}="${value}"`).join(' ')}${inner ? `>${inner}</node>` : ' />'}`;
};
const screen = (...rows) => `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">${node({ class: 'android.widget.FrameLayout' }, rows.join(''))}</hierarchy>`;

test('every node of a screen dump is read, with XML entities decoded', () => {
  const nodes = parseScreen(screen(
    node({ text: 'Diagnostics &amp; alerts', 'resource-id': 'android:id/title', bounds: '[10,20][110,220]' }),
    node({ text: 'one&#10;two &#x2713; &lt;b&gt; &quot;q&quot; &apos;a&apos;', 'content-desc': 'a &amp;quot; b', clickable: 'true', password: 'true' }),
  ));
  assert.equal(nodes.length, 3);
  assert.deepEqual(nodes[1], { text: 'Diagnostics & alerts', description: '', id: 'android:id/title', class: 'android.view.View', package: id,
    clickable: false, password: false, bounds: { left: 10, top: 20, right: 110, bottom: 220 } });
  assert.equal(nodes[2].text, 'one\ntwo ✓ <b> "q" \'a\'');
  // Decoded once: an escaped entity stays text.
  assert.equal(nodes[2].description, 'a &quot; b');
  assert.deepEqual([nodes[2].clickable, nodes[2].password], [true, true]);
  assert.throws(() => parseScreen('ERROR: could not get idle state.'), /not a screen dump/);
  assert.throws(() => parseScreen('<hierarchy rotation="0"></hierarchy>'), /not a screen dump/);
});

test('text on screen is matched exactly, in part, or across neighbouring nodes', () => {
  const nodes = parseScreen(screen(
    node({ text: 'Choose Open a new session to use the app again.' }),
    node({ text: ' Close\u00a0app ' }), node({ 'content-desc': 'Vehicle' }),
    node({ text: 'My Rivian Data ' }), node({ text: '0.2.0' }), node({ text: ' · source revision ' }), node({ text: 'abc' }), node({ text: ' · GPL' }),
  ));
  assert.equal(hasText(nodes, 'Open a new session'), false);
  assert.equal(containsText(nodes, 'Open a new session'), true);
  assert.equal(hasText(nodes, 'Close app'), true);
  assert.equal(hasText(nodes, 'Vehicle'), true);
  assert.equal(containsText(nodes, 'My Rivian Data 0.2.0'), false);
  assert.equal(readsAcross(nodes, 'My Rivian Data 0.2.0 · source revision abc ·'), true);
  assert.equal(readsAcross(nodes, 'source revision abc-dirty ·'), false);
  assert.throws(() => containsText(nodes, ''), /empty/);
  assert.throws(() => hasText(nodes, ' '), /empty/);
});

test('a label is tapped only where it can be reached', () => {
  const find = (label, options, ...rows) => centreOf(parseScreen(screen(...rows)), label, options);
  const button = node({ text: 'End session', bounds: '[100,200][301,260]' });
  assert.deepEqual(find('End session', {}, button), { x: 201, y: 230 });
  assert.deepEqual(find('End session', {}, node({ 'content-desc': 'End session', bounds: '[0,0][20,20]' }), button), { x: 10, y: 10 });
  assert.equal(find('End', {}, button), undefined);
  // Scrolled out of view: outside the window, flattened at its edge, or only a sliver left.
  for (const bounds of ['[100,2500][300,2560]', '[100,2400][300,2400]', '[100,2395][300,2400]', '[100,300][300,200]']) {
    assert.equal(find('End session', {}, node({ text: 'End session', bounds })), undefined, bounds);
    assert.deepEqual(find('End session', {}, node({ text: 'End session', bounds }), button), { x: 201, y: 230 }, bounds);
  }
  // Android can report a dialog button in capitals.
  assert.equal(find('Restart', {}, node({ text: 'RESTART' })), undefined);
  assert.deepEqual(find('Restart', { ignoreCase: true }, node({ text: 'RESTART' })), { x: 540, y: 1200 });
});

test('the failure log lists each visible text once, cut and limited', () => {
  const nodes = parseScreen(screen(node({ text: 'A' }), node({ text: 'A', 'content-desc': 'B' }), node({ text: 'x'.repeat(200) }), node({ text: 'C' })));
  assert.deepEqual(visibleText(nodes), ['A', 'B', 'x'.repeat(120), 'C']);
  assert.deepEqual(visibleText(nodes, 2), ['A', 'B']);
});

// `dumpsys package ID`. Newer releases print the flags twice, as flags and pkgFlags.
const packageDump = ({ flags = 'HAS_CODE ALLOW_CLEAR_USER_DATA', permissions = ['android.permission.INTERNET'] } = {}) => [
  'Activity Resolver Table:', '  Non-Data Actions:', '      android.intent.action.MAIN:', `        1234 ${id}/org.myriviandata.app.MainActivity filter 5678`, '',
  'Packages:', `  Package [${id}] (c0ffee):`, '    appId=10190', '    versionCode=2000 minSdk=24 targetSdk=37', '    versionName=0.2.0',
  `    flags=[ ${flags} ]`, '    privateFlags=[ PRIVATE_FLAG_ACTIVITIES_RESIZE_MODE_RESIZEABLE ]', `    pkgFlags=[ ${flags} ]`,
  ...(permissions.length ? ['    requested permissions:', ...permissions.map(name => `      ${name}`)] : []),
  '    install permissions:', '      android.permission.INTERNET: granted=true', '    User 0: ceDataInode=1 installed=true', '',
  'Queries:', '  flags=[ DEBUGGABLE ]', '',
].join('\r\n');

test('the installed package reports its flags and every permission it requests', () => {
  const own = `${id}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`;
  assert.deepEqual(packageFacts(packageDump({ permissions: ['android.permission.INTERNET', `${own}: restricted=true`] }), id),
    { flags: ['HAS_CODE', 'ALLOW_CLEAR_USER_DATA'], permissions: ['android.permission.INTERNET', own] });
  assert.deepEqual(packageFacts(packageDump({ flags: 'DEBUGGABLE HAS_CODE ALLOW_BACKUP' }), id).flags, ['DEBUGGABLE', 'HAS_CODE', 'ALLOW_BACKUP']);
  assert.deepEqual(packageFacts(packageDump({ permissions: [] }), id).permissions, []);
  // Nothing readable is an error, never "no flags".
  assert.throws(() => packageFacts(`Unable to find package: ${id}`, id), /does not describe/);
  assert.throws(() => packageFacts(packageDump(), 'org.myriviandata.app'), /does not describe/);
  assert.throws(() => packageFacts(packageDump({ flags: '' }), id), /no package flags/);
});

test('the WebView provider and its major version are read', () => {
  const dump = line => `Current WebView Update Service state\n  Fallback logic enabled: false\n  ${line}\n  Minimum targetSdkVersion: 33\n`;
  assert.deepEqual(webViewProvider(dump('Current WebView package (name, version): (com.google.android.webview, 124.0.6367.219)')),
    { name: 'com.google.android.webview', version: '124.0.6367.219', major: 124, supported: true });
  assert.equal(webViewProvider(dump('Current WebView package (name, version): (com.android.webview, 116.0.1.2)')).supported, true);
  assert.equal(webViewProvider(dump('Current WebView package (name, version): (com.android.webview, 115.9.9.9)')).supported, false);
  assert.throws(() => webViewProvider(dump('Current WebView package is null')), /WebView version/);
});

// `aapt2 dump badging FILE.apk`.
test('the APK names its application ID, version and launchable activities', () => {
  const text = [
    `package: name='${id}' versionCode='2000' versionName='0.2.0' platformBuildVersionName='17' compileSdkVersion='37'`,
    "minSdkVersion:'24'", "uses-permission: name='android.permission.INTERNET'",
    "launchable-activity: name='org.myriviandata.app.MainActivity'  label='My Rivian Data Dev' icon=''",
    "launchable-activity: name='org.myriviandata.app.SampleLauncher'  label='My Rivian Data Dev (Sample)' icon=''", '',
  ].join('\n');
  assert.deepEqual(parseBadging(text), { applicationId: id, versionName: '0.2.0', activities: ['org.myriviandata.app.MainActivity', 'org.myriviandata.app.SampleLauncher'] });
  assert.deepEqual(parseBadging(text.split('\n')[0]).activities, []);
  assert.throws(() => parseBadging('not an apk'), /Cannot read the APK identity/);
});

test('the log extract keeps the last lines about the app and its runtime', () => {
  const log = [`1 I ActivityManager: Start proc 9:${id}/u0a1`, '2 D Other: noise', '3 E AndroidRuntime: FATAL', '4 I chromium: [INFO] console', '5 I RustStdoutStderr: panicked', '6 I Tauri/Plugin: x', ''].join('\r\n');
  assert.deepEqual(relevantLog(log, id).map(line => line[0]), ['1', '3', '4', '5', '6']);
  assert.deepEqual(relevantLog(log, id, 2).map(line => line[0]), ['5', '6']);
});

test('a dirty revision is accepted only while the tree is dirty', () => {
  assert.deepEqual(acceptedRevisions('abc\n', ''), ['abc']);
  assert.deepEqual(acceptedRevisions('abc\n', ' M ui/src/main.tsx\n'), ['abc', 'abc-dirty']);
  assert.throws(() => acceptedRevisions('', ''), /source revision/);
});

test('one APK is chosen: the named one, the packaged one, or the built one', context => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'android-smoke-'));
  context.after(() => rmSync(base, { recursive: true, force: true }));
  const packaged = path.join(base, 'dist/android');
  const built = path.join(base, 'release');
  const directories = [packaged, built];
  const problem = pattern => assert.throws(() => findApk({ directories }), error => pattern.test(error.message) && directories.every(name => error.message.includes(name)));
  problem(/found 0/);
  mkdirSync(built);
  writeFileSync(path.join(built, 'output-metadata.json'), '{}');
  problem(/found 0/);
  writeFileSync(path.join(built, 'app.apk'), '');
  assert.equal(findApk({ directories }), path.join(built, 'app.apk'));
  writeFileSync(path.join(built, 'second.apk'), '');
  problem(/found 2/);
  // An existing bundle directory decides, even when it is empty.
  mkdirSync(packaged, { recursive: true });
  problem(/found 0/);
  writeFileSync(path.join(packaged, 'bundle.apk'), '');
  assert.equal(findApk({ directories }), path.join(packaged, 'bundle.apk'));
  assert.equal(findApk({ named: path.join(built, 'app.apk'), directories }), path.join(built, 'app.apk'));
  assert.throws(() => findApk({ named: path.join(built, 'none.apk'), directories }), /No APK at/);
});

test('only the documented options are accepted', () => {
  assert.deepEqual(smokeOptions([]), { startEmulator: false });
  assert.deepEqual(smokeOptions(['--start-emulator', '--apk', 'a.apk', '--diagnostics', 'out']), { startEmulator: true, apk: 'a.apk', diagnostics: 'out' });
  for (const args of [['--bogus'], ['--apk'], ['--apk', '--start-emulator'], ['--diagnostics', ''], ['a.apk'], ['--apk', 'a', '--apk', 'b']]) {
    assert.throws(() => smokeOptions(args), /Usage: node scripts\/android-smoke\.mjs/, args.join(' '));
  }
});

test('the script stops with a clear message before it touches a device', () => {
  const start = (args, home) => spawnSync(process.execPath, [path.join(root, 'scripts/android-smoke.mjs'), ...args],
    { encoding: 'utf8', env: { ...process.env, ANDROID_HOME: home } });
  const usage = start(['--bogus'], '');
  assert.equal(usage.status, 1);
  assert.match(usage.stderr, /Usage:/);
  const missing = start([], path.join(root, 'no-such-sdk'));
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Set ANDROID_HOME/);
});
