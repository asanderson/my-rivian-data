import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { acceptedRevisions, appLog, centreOf, collectable, containsText, describePlace, findApk, focusedWindow, hasText, homeActivity, packageFacts, parseBadging, parseScreen, placeOf, readsAcross, relevantLog,
  requireVersion, sampleShown, sampleText, SIGN_IN, smokeOptions, visibleText, webViewProvider } from '../lib/android-smoke.mjs';
import { root } from '../lib/process.mjs';

// The first CI run (API 35 emulator, 2027-01-02) printed parts of what is read here.
// A comment says where a text below is from that run. The rest, such as how a file is
// laid out around a value, comes from knowledge of Android and its tools; compare it
// with the diagnostics of a failed run.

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

test('a control cut off at the edge of the page is not taken for a visible one', () => {
  // Bounds from the third CI round: a press on this strip of Close app did nothing.
  const web = bounds => node({ class: 'android.webkit.WebView', bounds });
  const page = (...rows) => parseScreen(screen(web('[0,128][1080,2337]'), web('[0,128][1080,2339]'), ...rows));
  const nodes = page(
    node({ text: 'Overview', class: 'android.widget.Button', bounds: '[0,0][0,0]' }),
    node({ text: 'Your workspace', bounds: '[42,128][267,16]' }),
    node({ text: 'End session', class: 'android.widget.Button', clickable: 'true', bounds: '[42,128][304,156]' }),
    node({ text: 'Close app', class: 'android.widget.Button', clickable: 'true', bounds: '[861,128][1042,156]' }),
    node({ text: 'Sign in', class: 'android.widget.Button', clickable: 'true', bounds: '[107,1731][973,1850]' }),
    node({ text: 'Your password is sent', bounds: '[107,1899][973,2339]' }),
  );
  const close = placeOf(nodes, 'Close app');
  assert.deepEqual([close.centre, close.hidden], [{ x: 952, y: 142 }, 'up']);
  assert.equal(describePlace(close), 'bounds [861,128][1042,156], visible area [0,128][1080,2337]');
  assert.equal(placeOf(nodes, 'End session').hidden, 'up');
  assert.equal(placeOf(nodes, 'Your password is sent').hidden, 'down');
  const signIn = placeOf(nodes, 'Sign in');
  assert.deepEqual([signIn.centre, signIn.hidden], [{ x: 540, y: 1791 }, undefined]);
  for (const label of ['Overview', 'Your workspace']) assert.equal(placeOf(nodes, label), undefined, label);
  // The margin, at both edges.
  const hidden = bounds => placeOf(page(node({ text: 'x', bounds })), 'x').hidden;
  assert.deepEqual(['[0,143][99,300]', '[0,144][99,300]', '[0,2200][99,2321]', '[0,2200][99,2322]'].map(hidden), ['up', undefined, undefined, 'down']);
  // A dialog of its own is not a page: nothing in it scrolls.
  assert.equal(placeOf(parseScreen(screen(node({ text: 'Cancel', bounds: '[600,2300][800,2400]' }))), 'Cancel').hidden, undefined);
});

test('the failure log lists each visible text once, cut and limited', () => {
  const nodes = parseScreen(screen(node({ text: 'A' }), node({ text: 'A', 'content-desc': 'B' }), node({ text: 'x'.repeat(200) }), node({ text: 'C' })));
  assert.deepEqual(visibleText(nodes), ['A', 'B', 'x'.repeat(120), 'C']);
  assert.deepEqual(visibleText(nodes, 2), ['A', 'B']);
});

test('sample mode is recognized by its notice, and any trace of it spoils a live page', () => {
  // The texts of the signed-out page in the run, when its title still said "Offline demo".
  const live = title => parseScreen(screen(...[title, 'Skip to main content', 'Application navigation', 'My Rivian Data home', 'Owner features', 'Overview', 'Charging',
    'Vehicle health', 'Location', 'Developer tools', 'API explorer', 'Your workspace', 'End session', 'Close app', 'Connect your Rivian account', 'YOUR VEHICLES. YOUR DATA.',
    'Sign in with the email and password you use at rivian.com to view your vehicles and their available data.', 'Email address', 'Password', 'Remember sign-in on this device',
    'Your sign-in is kept in memory unless you choose to remember it on this device.', 'Sign in',
    'On your device · Your Rivian dataMy Rivian Data is an independent, unofficial project.', 'About and licenses'].map(text => node({ text }))));
  const old = live('My Rivian Data · Offline demo');
  assert.equal(containsText(old, SIGN_IN), true);
  assert.equal(sampleText(old), 'Offline demo');
  assert.equal(sampleText(live('My Rivian Data')), undefined);
  // The title and a vehicle name alone do not make a sample page.
  const sample = (...texts) => parseScreen(screen(...['My Rivian Data · Offline demo', 'Demo R1T', ...texts].map(text => node({ text }))));
  assert.equal(sampleShown(sample()), false);
  assert.equal(sampleShown(sample('Offline demo', ' Sample vehicles and data only. No account is connected, and nothing here can change your vehicle.')), true);
  assert.equal(sampleShown(sample('Offline demo Sample vehicles and data only. No account is connected, and nothing here can change your vehicle.')), true);
});

// `dumpsys package ID`. The run printed these flags and permissions, as read from this
// layout. Newer releases print the flags twice, as flags and pkgFlags.
const own = `${id}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`;
const packageDump = ({ flags = 'HAS_CODE ALLOW_CLEAR_USER_DATA', permissions = ['android.permission.INTERNET', own] } = {}) => [
  'Activity Resolver Table:', '  Non-Data Actions:', '      android.intent.action.MAIN:', `        1234 ${id}/org.myriviandata.app.MainActivity filter 5678`, '',
  'Packages:', `  Package [${id}] (c0ffee):`, '    appId=10190', '    versionCode=2000 minSdk=24 targetSdk=37', '    minExtensionVersions=[]', '    versionName=0.2.0',
  `    flags=[ ${flags} ]`, '    privateFlags=[ PRIVATE_FLAG_ACTIVITIES_RESIZE_MODE_RESIZEABLE ]', `    pkgFlags=[ ${flags} ]`,
  ...(permissions.length ? ['    requested permissions:', ...permissions.map(name => `      ${name}`)] : []),
  '    install permissions:', '      android.permission.INTERNET: granted=true', '    User 0: ceDataInode=1 installed=true', '',
  'Queries:', '  flags=[ DEBUGGABLE ]', '',
].join('\r\n');

test('the installed package reports its flags and every permission it requests', () => {
  const facts = { versionName: '0.2.0', versionCode: '2000', flags: ['HAS_CODE', 'ALLOW_CLEAR_USER_DATA'], permissions: ['android.permission.INTERNET', own] };
  assert.deepEqual(packageFacts(packageDump(), id), facts);
  assert.deepEqual(packageFacts(packageDump({ permissions: ['android.permission.INTERNET', `${own}: restricted=true`] }), id), facts);
  assert.deepEqual(packageFacts(packageDump({ flags: 'DEBUGGABLE HAS_CODE ALLOW_BACKUP' }), id).flags, ['DEBUGGABLE', 'HAS_CODE', 'ALLOW_BACKUP']);
  assert.deepEqual(packageFacts(packageDump({ permissions: [] }), id).permissions, []);
  // Nothing readable is an error, never "no flags".
  assert.throws(() => packageFacts(`Unable to find package: ${id}`, id), /does not describe/);
  assert.throws(() => packageFacts(packageDump(), 'org.myriviandata.app'), /does not describe/);
  assert.throws(() => packageFacts(packageDump({ flags: '' }), id), /no package flags/);
});

test('an installed package of another version is refused', () => {
  const source = { version: '0.2.0', versionCode: 2000 };
  assert.doesNotThrow(() => requireVersion(packageFacts(packageDump(), id), source));
  // What the device reported in the runs before the package got the source version.
  const earlier = packageFacts(packageDump().replace('versionCode=2000', 'versionCode=1').replace('versionName=0.2.0', 'versionName=1.0'), id);
  assert.throws(() => requireVersion(earlier, source), /version 1\.0 with code 1; this source is 0\.2\.0 with code 2000/);
  assert.throws(() => requireVersion({ ...source, versionName: '0.2.0', versionCode: '1' }, source), /with code 1;/);
  assert.throws(() => requireVersion({ versionName: '0.2.0-x', versionCode: '2000' }, source), /0\.2\.0-x/);
  assert.throws(() => requireVersion({}, source), /version \(none\)/);
});

test('a failed run reads a device it did not start only after installing the app there', () => {
  assert.equal(collectable({ startedEmulator: true, installed: false }), 'everything');
  assert.equal(collectable({ startedEmulator: true, installed: true }), 'everything');
  assert.equal(collectable({ startedEmulator: false, installed: false }), 'nothing');
  assert.equal(collectable({ startedEmulator: false, installed: true }), 'app');
});

test('the app log leaves out what other apps wrote', () => {
  // Process starts from the third CI round; the lines after them are made up.
  const lines = [
    '01-02 17:55:53.993   558   591 I ActivityManager: Start proc 2376:org.myriviandata.app.dev/u0a209 for next-top-activity {org.myriviandata.app.dev/org.myriviandata.app.SampleLauncher}',
    '01-02 17:57:11.206   558   591 I ActivityManager: Start proc 5077:org.myriviandata.app.dev:restart/u0a209 for next-top-activity {org.myriviandata.app.dev/org.myriviandata.app.RestartActivity}',
    '01-02 17:57:12.000  2376  2400 I chromium: ours', '01-02 17:57:12.000  5077  5077 E AndroidRuntime: ours',
  ];
  const others = ['01-02 17:55:54.000   558   591 I ActivityManager: Start proc 2999:com.example.chat/u0a99 for service',
    '01-02 17:57:12.000  2999  2999 I chromium: a private message', '01-02 17:57:12.000   700  2376 I Chat: same number, but a thread', '01-02 17:57:12.000  2999  2999 E AndroidRuntime: theirs',
    '01-02 17:57:12.000  2999  2999 I Chat: org.myriviandata.app.devices'];
  assert.deepEqual(appLog([...lines, ...others, ''].join('\n'), id), lines);
});

test('the WebView provider and its major version are read', () => {
  // From the run, shortened at the end.
  const dump = line => ['Current WebView Update Service state', `  ${line}`, '  Minimum targetSdkVersion: 33', '  Minimum WebView version code: 636771938',
    '  WebView package dirty: false', '  Any WebView package installed: true', '  Preferred WebView package (name, version): (com.google.android.webview, 124.0.6367.219)', ''].join('\n');
  assert.deepEqual(webViewProvider(dump('Current WebView package (name, version): (com.google.android.webview, 124.0.6367.219)')),
    { name: 'com.google.android.webview', version: '124.0.6367.219', major: 124, supported: true });
  assert.equal(webViewProvider(dump('Current WebView package (name, version): (com.android.webview, 116.0.1.2)')).supported, true);
  assert.equal(webViewProvider(dump('Current WebView package (name, version): (com.android.webview, 115.9.9.9)')).supported, false);
  assert.throws(() => webViewProvider(dump('Current WebView package is null')), /WebView version/);
});

test('the window in front is read from the focus lines', () => {
  // From the second CI run, when Back had left the app in front.
  const front = focusedWindow([
    '  mCurrentFocus=Window{6a3caa0 u0 org.myriviandata.app.dev/org.myriviandata.app.MainActivity}',
    '  mFocusedApp=ActivityRecord{9fe4c11 u0 org.myriviandata.app.dev/org.myriviandata.app.MainActivity t7}',
    '      mLastFocusedRootTask=Task{a66c412 #7 type=standard A=10209:org.myriviandata.app.dev}',
    '    mFocusedWindow=Window{6a3caa0 u0 org.myriviandata.app.dev/org.myriviandata.app.MainActivity}', '  mTopFocusedDisplayId=0'].join('\n'));
  assert.deepEqual(front, { title: `${id}/org.myriviandata.app.MainActivity`, package: id });
  // Window names from the same run: a system window belongs to no app.
  assert.deepEqual(focusedWindow('  mCurrentFocus=Window{df8dd0c u0 NotificationShade}\r\n'), { title: 'NotificationShade', package: '' });
  assert.equal(focusedWindow('  mCurrentFocus=null\n  mFocusedApp=null\n'), undefined);
  assert.equal(focusedWindow(''), undefined);
});

// `cmd package resolve-activity --brief`: this layout is from knowledge. The run's device
// log names the packages and the two stand-ins' activities.
test('a stand-in home activity is told apart from the real home screen', () => {
  const answer = component => homeActivity(`priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true\n${component}\n`);
  assert.deepEqual(answer('com.google.android.apps.nexuslauncher/.NexusLauncherActivity'),
    { component: 'com.google.android.apps.nexuslauncher/.NexusLauncherActivity', package: 'com.google.android.apps.nexuslauncher', standIn: false });
  for (const component of ['com.google.android.googlesdksetup/.DefaultActivity', 'com.android.settings/.FallbackHome', 'com.android.settings/com.android.settings.FallbackHome', 'android/com.android.internal.app.ResolverActivity']) {
    assert.equal(answer(component).standIn, true, component);
  }
  assert.throws(() => homeActivity('No activity found\n'), /home activity: No activity found/);
});

// `aapt2 dump badging FILE.apk`. In the run it gave version 1.0 and MainActivity only, not its alias.
test('the APK names its application ID, version and launchable activities', () => {
  const text = [
    `package: name='${id}' versionCode='2000' versionName='1.0' platformBuildVersionName='17' compileSdkVersion='37'`,
    "minSdkVersion:'24'", "uses-permission: name='android.permission.INTERNET'",
    "launchable-activity: name='org.myriviandata.app.MainActivity'  label='My Rivian Data Dev' icon=''",
    '',
  ].join('\n');
  assert.deepEqual(parseBadging(text), { applicationId: id, versionName: '1.0', activities: ['org.myriviandata.app.MainActivity'] });
  assert.deepEqual(parseBadging(text.split('\n')[0]).activities, []);
  assert.throws(() => parseBadging('not an apk'), /Cannot read the APK identity/);
});

test('the log extract keeps app and crash lines, not the runtime starts of the test itself', () => {
  const log = [
    `01-02 17:11:01.100   512   600 I ActivityManager: Start proc 6400:${id}/u0a190 for next-top-activity`,
    // The run's whole extract was lines like these four, from the test's own uiautomator calls.
    '01-02 17:11:02.512  6418  6418 D AndroidRuntime: >>>>>> START com.android.internal.os.RuntimeInit uid 2000 <<<<<<',
    '01-02 17:11:02.515  6418  6418 I AndroidRuntime: Using default boot image',
    '01-02 17:11:02.579  6418  6418 D nativeloader: InitDefaultPublicLibraries for_preload=1: libc.so:libwebviewchromium_plat_support.so',
    '01-02 17:11:03.631  6418  6418 D AndroidRuntime: Shutting down VM',
    '01-02 17:11:04.000  6400  6400 E AndroidRuntime: FATAL EXCEPTION: main',
    '01-02 17:11:04.100  6400  6400 I chromium: [INFO:CONSOLE(1)] "x"',
    '01-02 17:11:04.200  6400  6400 I RustStdoutStderr: panicked',
    '01-02 17:11:04.300  6400  6400 D Tauri/Plugin: x', '',
  ].join('\r\n');
  const tags = lines => lines.map(line => line.slice(31).split(':')[0]);
  assert.deepEqual(tags(relevantLog(log, id)), ['I ActivityManager', 'E AndroidRuntime', 'I chromium', 'I RustStdoutStderr', 'D Tauri/Plugin']);
  assert.deepEqual(tags(relevantLog(log, id, 2)), ['I RustStdoutStderr', 'D Tauri/Plugin']);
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
