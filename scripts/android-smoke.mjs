import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, statfsSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acceptedRevisions, appLog, centreOf, collectable, containsText, describePlace, findApk, focusedWindow, hasText, homeActivity, MINIMUM_WEBVIEW, packageFacts, parseBadging, parseScreen, placeOf, readsAcross, relevantLog,
  requireVersion, SAMPLE_VEHICLE, sampleShown, sampleText, SIGN_IN, smokeOptions, visibleText, webViewProvider } from './lib/android-smoke.mjs';
import { androidVersionCode, readSharedVersion } from './lib/app-version.mjs';
import { main, root, run } from './lib/process.mjs';

// Installs the built APK and checks what can be observed without an account. It never
// signs in and types nothing. It proves nothing about a real account or vehicle.
//
// What a failed run collects depends on the device:
// - an emulator this run started: the screen, the whole device log and system state;
// - any other device, once this run has installed the app there: the screen only while
//   the app alone is on it, the log lines of and about the app, and its package record.
//   No screenshot, since that would also show the status bar and notifications;
// - any other device before that: only the failure itself. An app that is already
//   installed may be signed in, and the screen and log belong to the device's owner.
//
//   node scripts/android-smoke.mjs --start-emulator   create, start and stop a headless emulator
//   node scripts/android-smoke.mjs                    use the one running emulator or attached device
//
// --apk PATH names the APK; --diagnostics DIR says where a failed run writes what it saw.
// Linux and macOS. The step that needs the clock moved runs on an emulator only.

const sdk = process.env.ANDROID_HOME ?? '';
const adb = path.join(sdk, 'platform-tools/adb');
const IMAGE = 'system-images;android-35;google_apis;x86_64';
const AVD = 'my-rivian-data-smoke';
const PORT = 5554;
const MAIN_ENTRY = 'org.myriviandata.app.MainActivity';
const SAMPLE_ENTRY = 'org.myriviandata.app.SampleLauncher';
const DUMP = '/data/local/tmp/my-rivian-data-screen.xml';
// Native code ends an unused local session after one hour (SESSION_IDLE in crates/rivian-app/src/lib.rs).
const PAST_IDLE_SECONDS = 2 * 3600;

const NEW_SESSION = 'Open a new session';
const EXPIRED = 'Your session has expired. Choose Open a new session to continue.';
const ABOUT = 'About and licenses';
const PROMPT = 'Switch modes?';
const UNAVAILABLE = ['Vehicle information is unavailable', 'We could not load this sample'];
// Any of these ends a wait at once: the screen will not recover by itself.
const FATAL = ['This device needs a newer system WebView.', 'We could not open your workspace.', 'The app could not continue.'];

let serial; // Set when this script starts the emulator; otherwise adb picks the only device.
let id = '';
let lastScreen = '';
let installed = false; // This run put the app on the device.
let current = 'start';
let emulator;
const passed = [];

/** An answer that waiting longer cannot change. */
class Stop extends Error {}
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

/** The one place that runs a device or SDK command. Bounded; a failure says what ran and what it printed. */
function call(command, args, { input, seconds = 60, env, encoding = 'utf8', say = false, stdio = 'pipe' } = {}) {
  const line = `${path.basename(command)} ${args.join(' ')}`;
  if (say) console.log(`  > ${line}`);
  const result = spawnSync(command, args, { cwd: root, encoding, stdio, input: input ?? '', timeout: seconds * 1000, maxBuffer: 128 * 1_048_576,
    ...(env ? { env: { ...process.env, ...env } } : {}) });
  const printed = () => `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim().slice(-3000);
  if (result.error?.code === 'ETIMEDOUT') throw new Error(`No answer within ${seconds} seconds: ${line}\n${printed()}`);
  if (result.error) throw new Error(`Unable to run ${line}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`Failed (${result.status ?? result.signal}): ${line}\n${printed()}`);
  return result.stdout;
}
const device = (args, options) => call(adb, [...(serial ? ['-s', serial] : []), ...args], options);
// adb joins these words with spaces and the device's shell reads the line.
const shell = (line, options) => device(['shell', line], options);

async function step(name, task, proves) {
  current = name;
  console.log(`\nSTEP ${name}`);
  await task();
  console.log(`ok ${name}`);
  if (proves) passed.push(proves);
}

/** Try until the probe gives an answer. The last problem is part of the message. */
async function until(description, probe, seconds) {
  const deadline = Date.now() + seconds * 1000;
  let problem = '';
  do {
    try { const value = probe(); if (value) return value; problem = ''; }
    catch (error) { if (error instanceof Stop) throw error; problem = `\nLast problem: ${error.message}`; }
    await sleep(1500);
  } while (Date.now() < deadline);
  throw new Error(`Timed out after ${seconds} seconds waiting for: ${description}${problem}`);
}

/** Every node of the window in front, including WebView content. Fails while the screen is changing. */
function screen() {
  shell(`rm -f ${DUMP}`);
  const said = shell(`uiautomator dump ${DUMP} 2>&1; true`);
  const xml = shell(`cat ${DUMP} 2>/dev/null; true`);
  if (!xml.includes('<hierarchy')) throw new Error(`uiautomator wrote no screen: ${said.trim()}`);
  lastScreen = xml;
  return parseScreen(xml);
}

function press(place, what) {
  const { x, y } = place.centre;
  console.log(`  tap "${what}" at ${x},${y}; ${describePlace(place)}`);
  shell(`input tap ${x} ${y}`);
}

/** The app's own nodes. Fails while something else is in front. */
function appScreen() {
  const nodes = screen();
  const own = nodes.filter(node => node.package === id);
  if (own.length) return own;
  // A slow emulator can report that one of its own processes is not responding.
  const notice = visibleText(nodes).find(text => /isn.t responding/.test(text));
  const wait = placeOf(nodes, 'Wait');
  if (notice && !notice.includes('My Rivian Data') && wait) { console.log(`  system notice: ${notice}`); press(wait, 'Wait'); }
  // Another app's text may be private on a device that is not this run's own.
  const other = emulator ? visibleText(nodes, 5).join(' | ') || '(no text)' : [...new Set(nodes.map(node => node.package))].join(', ');
  throw new Error(`The app is not in front. On screen: ${other}`);
}

/** Drag the page by about a third of the window, slowly, so that two views overlap. */
function scroll(nodes, direction) {
  const { left, top, right, bottom } = nodes[0].bounds;
  const x = Math.round((left + right) / 2);
  const [low, high] = [0.7, 0.35].map(part => Math.round(top + (bottom - top) * part));
  const [from, to] = direction === 'down' ? [low, high] : [high, low];
  shell(`input swipe ${x} ${from} ${x} ${to} 1500`);
}

/**
 * Wait until `accept` finds its answer in one view of the app. With `toward`, also
 * look further down or up the page, and turn around where the page ends.
 */
function look(description, accept, { seconds = 180, toward, refuse = [] } = {}) {
  let direction = toward;
  let before = '';
  return until(description, () => {
    const nodes = appScreen();
    const refused = [...FATAL, ...refuse].find(text => containsText(nodes, text));
    if (refused) throw new Stop(`The screen says "${refused}". Expected: ${description}`);
    const value = accept(nodes);
    if (value || !direction) return value;
    const now = JSON.stringify(nodes);
    if (now === before) direction = direction === 'down' ? 'up' : 'down';
    before = now;
    scroll(nodes, direction);
    return undefined;
  }, seconds);
}

/**
 * Find a control and scroll until it is clear of the edges of the visible area. At the
 * end of the page it can stay at the edge: when two drags in a row move nothing, there
 * is no more page beyond it, so nothing of it is hidden.
 */
async function bringIntoView(label, { toward, ignoreCase } = {}) {
  const find = way => look(`"${label}" in view`, nodes => {
    const place = placeOf(nodes, label, { ignoreCase });
    return place && { place, nodes };
  }, { toward: way });
  let { place, nodes } = await find(toward);
  for (let drags = 0, still = 0; place.hidden; drags += 1) {
    if (still === 2) {
      console.log(`  "${label}" is at the end of the page; ${describePlace(place)}`);
      break;
    }
    if (drags === 8) throw new Error(`Cannot bring "${label}" fully into view: ${describePlace(place)}`);
    const before = JSON.stringify(nodes);
    const way = place.hidden;
    scroll(nodes, way);
    ({ place, nodes } = await find(way));
    still = JSON.stringify(nodes) === before ? still + 1 : 0;
  }
  return place;
}

/** One press, never repeated: a press that does nothing has to fail its step. */
async function tap(label, options) {
  press(await bringIntoView(label, options), label);
}

/** All content of the page, from the session controls at its top to the About panel at its end. */
async function wholePage() {
  await bringIntoView('Close app', { toward: 'up' });
  const all = [];
  for (let view = 0; view < 30; view += 1) {
    const nodes = await look('a view of the page', own => own);
    all.push(...nodes);
    if (centreOf(nodes, ABOUT)) return all;
    scroll(nodes, 'down');
  }
  throw new Error(`The end of the page ("${ABOUT}") was not reached in 30 views.`);
}

/** The app's process ID, or '' when it is not running. RestartActivity's process has another name. */
function processId() {
  const pid = shell(`pidof ${id}; true`).trim();
  if (pid && !/^\d+$/.test(pid)) throw new Error(`Cannot read one process ID for ${id}: ${pid}`);
  return pid;
}
function runningId() {
  const pid = processId();
  if (!pid) throw new Error('The app is not running.');
  return pid;
}
function expectSameProcess(pid, when) {
  const now = processId();
  if (now !== pid) throw new Error(`The process changed ${when}: it was ${pid} and is now ${now || 'gone'}.`);
}

/** Start one launcher entry the way a launcher does. */
function open(entry) {
  const said = shell(`am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${id}/${entry} 2>&1`, { say: true });
  if (/^\s*(?:Error|Exception|java\.)/m.test(said)) throw new Error(`The launcher entry ${entry} did not start: ${said.trim()}`);
}

const HOME = '-a android.intent.action.MAIN -c android.intent.category.HOME';
const findHome = () => homeActivity(shell(`cmd package resolve-activity --brief ${HOME} 2>&1; true`));
const inFront = () => focusedWindow(shell('dumpsys window'));
const setupFlags = () => `user_setup_complete=${shell('settings get secure user_setup_complete').trim()} device_provisioned=${shell('settings get global device_provisioned').trim()}`;

/** Window titles can be private too; on a device not started here, only the app's and the home screen's are shown. */
const windowName = (front, home) => !front ? '(no window)' : emulator || [id, home].includes(front.package) ? front.title : 'another app';

/**
 * Back can only leave the app if a home screen is behind it. A new emulator is still
 * running its own setup when it reports that it has started, and an app opened before
 * that ends can keep the home screen from starting at all, as a CI run showed.
 */
async function showHomeScreen() {
  console.log(`  setup before: ${setupFlags()}`);
  // Only the emulator this script started: a person's device keeps its settings.
  if (emulator) {
    for (const line of ['settings put secure user_setup_complete 1', 'settings put global device_provisioned 1']) shell(line, { say: true });
    console.log(`  setup after: ${setupFlags()}`);
  }
  let seen = '';
  const { home, front } = await until('the home screen in front', () => {
    const home = findHome();
    const front = inFront();
    const now = `home activity ${home.component}; in front: ${windowName(front, home.package)}`;
    if (now !== seen) console.log(`  ${now}`);
    seen = now;
    if (home.standIn) throw new Error(`The device is still setting up: ${now}`);
    if (front?.package === home.package) return { home, front };
    shell(`am start ${HOME} 2>&1`);
    throw new Error(`Not in front yet: ${now}`);
  }, 180);
  console.log(`  home screen: ${home.package}, window ${front.title}`);
}

function newestBuildTool(name) {
  const base = path.join(sdk, 'build-tools');
  const versions = existsSync(base) ? readdirSync(base).sort((left, right) => left.localeCompare(right, undefined, { numeric: true })) : [];
  const tool = path.join(base, versions.at(-1) ?? '', name);
  if (!versions.length || !existsSync(tool)) throw new Error(`Cannot find ${name} in ANDROID_HOME/build-tools.`);
  return tool;
}

async function startEmulator() {
  // Its own directory: avdmanager and the emulator do not agree on the default on every machine.
  const home = mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'my-rivian-data-avd-'));
  const env = { ANDROID_AVD_HOME: home };
  const tools = path.join(sdk, 'cmdline-tools/latest/bin');
  await step('install the emulator image', () => {
    const disk = statfsSync(home);
    console.log(`  ${IMAGE}; free disk space: ${Math.round(disk.bavail * disk.bsize / 1_073_741_824)} GiB`);
    call(path.join(tools, 'sdkmanager'), ['--install', IMAGE, 'emulator', 'platform-tools'], { input: 'y\n'.repeat(50), seconds: 1200, say: true });
  });
  await step('create the emulator', () => {
    // The answer is for "Do you wish to create a custom hardware profile?".
    call(path.join(tools, 'avdmanager'), ['create', 'avd', '--force', '--name', AVD, '--package', IMAGE, '--device', 'pixel_6'], { input: 'no\n', seconds: 120, env, say: true });
  });
  await step('start the emulator', async () => {
    // The server outlives this call, so it gets no pipe that would keep the call waiting.
    call(adb, ['start-server'], { stdio: 'ignore' });
    if (call(adb, ['devices']).includes(`emulator-${PORT}`)) throw new Error(`An emulator already runs on port ${PORT}. Stop it, or leave out --start-emulator.`);
    serial = `emulator-${PORT}`;
    const log = path.join(home, 'emulator.log');
    const output = openSync(log, 'w');
    const args = ['-avd', AVD, '-port', String(PORT), '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-accel', 'on', '-memory', '4096', '-gpu', 'swiftshader_indirect'];
    console.log(`  > emulator ${args.join(' ')}`);
    const child = spawn(path.join(sdk, 'emulator/emulator'), args, { detached: true, stdio: ['ignore', output, output], env: { ...process.env, ...env } });
    closeSync(output);
    emulator = { child, log, ended: undefined };
    child.on('error', error => { emulator.ended = error.message; });
    child.on('exit', (code, signal) => { emulator.ended = `exit ${code ?? signal}`; });
    child.unref();
    const alive = () => { if (emulator.ended) throw new Stop(`The emulator stopped (${emulator.ended}). See its output below.`); };
    await until('the emulator to finish starting', () => { alive(); return shell('getprop sys.boot_completed').trim() === '1'; }, 600);
    await until('the package manager', () => { alive(); return shell('pm path android').startsWith('package:'); }, 180);
  });
}

async function stopEmulator() {
  if (!emulator || emulator.ended) return;
  console.log('\nStopping the emulator.');
  try { device(['emu', 'kill'], { seconds: 30 }); } catch (error) { console.error(error.message); }
  for (let waited = 0; waited < 30 && !emulator.ended; waited += 1) await sleep(1000);
  if (!emulator.ended) {
    console.error('The emulator did not stop when asked; ending its process.');
    emulator.child.kill('SIGKILL');
  }
}

let clock; // While the device clock is moved: how it was set before.
function setClock(seconds) {
  const problems = [];
  // The first needs the `su` of a google_apis image; the second a shell that may set the time.
  for (const line of [`su 0 date @${seconds}`, `cmd alarm set-time ${seconds * 1000}`]) {
    try { shell(line, { say: true }); } catch (error) { problems.push(error.message); }
    const now = Number(shell('date +%s').trim());
    if (Math.abs(now - seconds) < 120) return;
    problems.push(`After "${line}" the device clock reads ${now}, not ${seconds}.`);
  }
  throw new Error(`Cannot set the device clock.\n${problems.join('\n')}`);
}
function restoreClock() {
  if (!clock) return;
  setClock(Math.floor(Date.now() / 1000));
  shell(`settings put global auto_time ${clock.automatic}`);
  clock = undefined;
}

/** Write what a failed run saw, and print enough of it that the log alone allows a first reading. */
function diagnose(error, directory) {
  mkdirSync(directory, { recursive: true });
  const save = (name, read) => {
    let content;
    try { content = read(); } catch (problem) { content = `Not available: ${problem.message}\n`; }
    try { writeFileSync(path.join(directory, name), content); } catch (problem) { console.error(`Cannot write ${name}: ${problem.message}`); }
    return String(content);
  };
  console.error(`\nFAILED STEP: ${current}\n${error.message}`);
  save('failure.txt', () => `Step: ${current}\nPassed before it: ${passed.join('; ') || 'nothing'}\n\n${error.stack}\n`);
  if (emulator) {
    const output = save('emulator.log', () => readFileSync(emulator.log, 'utf8'));
    console.error(`\nLast lines of the emulator's own output:\n${output.trimEnd().split('\n').slice(-20).join('\n')}`);
  }
  const scope = collectable({ startedEmulator: !!emulator, installed });
  if (scope === 'nothing') {
    console.error('\nNothing was read from the device: this run did not start it and had not installed the app, so its screen and log are not this test\'s to collect.');
    return;
  }
  // Without a device there is nothing more to read.
  try { device(['get-state'], { seconds: 15 }); } catch (problem) { console.error(`\nNo device to read: ${problem.message}`); return; }
  const all = scope === 'everything';
  const ownScreen = xml => {
    if (!all && parseScreen(xml).some(node => node.package !== id)) throw new Error('Something other than the app is on screen.');
    return xml;
  };
  if (all) save('screen.png', () => device(['exec-out', 'screencap', '-p'], { encoding: 'buffer' }));
  save('last-screen-during-step.xml', () => lastScreen ? ownScreen(lastScreen) : 'No screen was read.\n');
  let nodes;
  save('screen.xml', () => { screen(); const xml = ownScreen(lastScreen); nodes = parseScreen(xml); return xml; });
  console.error(`\nOn screen:\n${nodes ? visibleText(nodes).map(text => `  ${text}`).join('\n') || '  (no text)' : '  (not available; see screen.xml)'}`);
  const log = save('logcat.txt', () => {
    const output = device(['logcat', '-d', '-v', 'threadtime'], { seconds: 120 });
    return all ? output : appLog(output, id).join('\n');
  });
  save('package.txt', () => shell(`dumpsys package ${id}`));
  console.error(`\nLast device log lines about the app:\n${relevantLog(log, id).join('\n') || '(none)'}`);
  if (all) {
    save('activities.txt', () => shell('dumpsys activity activities'));
    save('window-focus.txt', () => shell('dumpsys window').split('\n').filter(line => /focus/i.test(line)).join('\n'));
  }
  console.error(`\n${save('setup.txt', () => `Setup: ${setupFlags()}\nHome activity: ${shell(`cmd package resolve-activity --brief ${HOME} 2>&1; true`).trim()}\nIn front: ${windowName(inFront())}`)}`);
  console.error(`\n${save('webview.txt', () => shell('dumpsys webviewupdate').trim())}`);
  console.error(`\nDiagnostics written to ${directory}`);
}

async function smoke(apk) {
  const version = readSharedVersion(root);
  const versionCode = androidVersionCode(version);
  const revisions = acceptedRevisions(run('git', ['rev-parse', 'HEAD'], { capture: true }), run('git', ['status', '--porcelain', '--untracked-files=no'], { capture: true }));
  let onEmulator = false;

  await step('read the device and its WebView', () => {
    // Older emulators use the first property, newer ones the second.
    onEmulator = [shell('getprop ro.kernel.qemu'), shell('getprop ro.boot.qemu')].some(value => value.trim() === '1');
    console.log(`  Android API level ${shell('getprop ro.build.version.sdk').trim()}${onEmulator ? ', emulator' : ''}`);
    const provider = webViewProvider(shell('dumpsys webviewupdate'));
    console.log(`  WebView ${provider.name} ${provider.version}`);
    if (!provider.supported) throw new Error(`The interface needs WebView ${MINIMUM_WEBVIEW} or newer; this device has ${provider.version}. Use a newer system image.`);
    if (!onEmulator) return;
    for (const line of ['svc power stayon true', 'input keyevent KEYCODE_WAKEUP', 'wm dismiss-keyguard']) shell(line);
    for (const name of ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']) shell(`settings put global ${name} 0`);
  });

  await step('install the APK and read the installed package', () => {
    if (shell(`pm list packages ${id}`).split(/\s+/).includes(`package:${id}`)) {
      // Uninstalling also removes a remembered sign-in, so only an emulator is cleaned here.
      if (!onEmulator) throw new Error(`${id} is already installed on this device. Uninstall it first if its data may be lost.`);
      device(['uninstall', id], { say: true });
    }
    device(['install', apk], { seconds: 300, say: true });
    installed = true;
    const facts = packageFacts(shell(`dumpsys package ${id}`), id);
    const { flags, permissions } = facts;
    console.log(`  version: ${facts.versionName}, code ${facts.versionCode}; expected: ${version}, code ${versionCode}`);
    console.log(`  flags: ${flags.join(' ')}\n  requested permissions: ${permissions.join(' ')}`);
    requireVersion(facts, { version, versionCode });
    if (flags.includes('DEBUGGABLE')) throw new Error('The installed package is debuggable.');
    if (flags.includes('ALLOW_BACKUP')) throw new Error('The installed package allows backup.');
    const android = permissions.filter(name => name.startsWith('android.permission.'));
    if (android.join(',') !== 'android.permission.INTERNET') throw new Error(`Expected only android.permission.INTERNET, found: ${android.join(', ') || 'none'}.`);
    const runAs = shell(`run-as ${id} id 2>&1; true`).trim();
    console.log(`  ${runAs}`);
    if (runAs.includes('uid=') || !/^run-as: .*not debuggable/m.test(runAs)) throw new Error(`run-as was not refused as for a package that is not debuggable: ${runAs || '(no answer)'}`);
  }, 'the installed package has the source version and its version code, is not debuggable, no backup, INTERNET as the only Android permission');

  await step('show the home screen', showHomeScreen);

  await step('open the sample entry', async () => {
    try { shell('logcat -c'); } catch { /* A longer log is only less handy. */ }
    open(SAMPLE_ENTRY);
    await look('the sample notice and a sample vehicle', sampleShown, { seconds: 420 });
  }, 'sample entry');

  await step('show a sample reading', () =>
    // Shown only after both the WASM and the native check accepted the request.
    look('the battery charge of the first sample vehicle', nodes => ['72%', '72 %'].some(value => hasText(nodes, value)) && hasText(nodes, 'Battery charge') || readsAcross(nodes, 'Battery charge 72%'),
      { toward: 'down', refuse: UNAVAILABLE }), 'a sample reading');

  await step('offer no sign-in form in sample mode', async () => {
    const page = await wholePage();
    if (!sampleShown(page)) throw new Error('The page read from top to end is not the sample page.');
    const found = [SIGN_IN, ...UNAVAILABLE].find(text => containsText(page, text)) ?? ['Email address', 'Password', 'Sign in'].find(text => hasText(page, text));
    if (found) throw new Error(`The sample page shows "${found}".`);
    if (page.some(node => node.class === 'android.widget.EditText')) throw new Error('The sample page has a text field.');
  }, 'no sign-in form in sample mode');

  await step('show the version and source revision', async () => {
    console.log(`  expected: ${version}, ${revisions.join(' or ')}`);
    await tap(ABOUT, { toward: 'down' });
    await look(`version ${version} and source revision ${revisions.join(' or ')}`,
      nodes => revisions.some(revision => readsAcross(nodes, `My Rivian Data ${version} · source revision ${revision} ·`)), { toward: 'down', refuse: ['App information'] });
  }, 'the About panel shows the source version and the built revision');

  if (onEmulator) {
    await step('show a native refusal', async () => {
      // Sample mode offers no tap that native code refuses, except with a local session that
      // has idled out. Its limits also count the device clock, so move that past the limit.
      // A refusal that lost its status or code on the way would show another message.
      const pid = runningId();
      clock = { automatic: shell('settings get global auto_time').trim() === '0' ? 0 : 1 };
      shell('settings put global auto_time 0');
      setClock(Number(shell('date +%s').trim()) + PAST_IDLE_SECONDS);
      await tap('Refresh data', { toward: 'up' });
      await look('the message for an expired session', nodes => hasText(nodes, EXPIRED), { refuse: UNAVAILABLE });
      restoreClock();
      await tap(NEW_SESSION, { toward: 'down' });
      await look('the sample vehicle after the expired session', sampleShown);
      expectSameProcess(pid, 'when the session expired');
    }, 'a native session refusal shown by the page');
  } else console.log('\nSKIP show a native refusal: it moves the device clock, which is done on an emulator only.');

  await step('end the session and open a new one', async () => {
    const pid = runningId();
    await tap('End session', { toward: 'up' });
    await look('the ended session', nodes => containsText(nodes, 'Your session has ended.') && hasText(nodes, NEW_SESSION) && !containsText(nodes, SAMPLE_VEHICLE));
    await tap(NEW_SESSION, { toward: 'down' });
    await look('the sample vehicle in the new session', sampleShown);
    expectSameProcess(pid, 'when the session was reopened');
  }, 'session end and reopen');

  const promptShown = nodes => hasText(nodes, PROMPT) && containsText(nodes, 'My Rivian Data will restart for Rivian account access.');
  await step('cancel the mode switch', async () => {
    const pid = runningId();
    open(MAIN_ENTRY);
    await look('the mode switch prompt', promptShown);
    await tap('Cancel', { ignoreCase: true });
    await look('the sample page without the prompt', nodes => sampleShown(nodes) && !hasText(nodes, PROMPT));
    expectSameProcess(pid, 'after Cancel');
  }, 'mode switch cancelled');

  await step('restart into the account entry', async () => {
    const pid = runningId();
    open(MAIN_ENTRY);
    await look('the mode switch prompt', promptShown);
    await tap('Restart', { ignoreCase: true });
    await look('the sign-in form without sample content', nodes => containsText(nodes, SIGN_IN) && !sampleText(nodes), { seconds: 300 });
    const now = runningId();
    if (now === pid) throw new Error(`The mode changed without a new process (${pid}).`);
  }, 'mode switch restarts the process');

  await step('show the whole sign-in form', async () => {
    const page = await wholePage();
    const fields = page.filter(node => node.class === 'android.widget.EditText');
    const missing = [
      [containsText(page, SIGN_IN), `"${SIGN_IN}"`], [hasText(page, 'Sign in'), 'the "Sign in" button'],
      [fields.some(node => !node.password), 'the email field'], [fields.some(node => node.password), 'the password field'],
    ].filter(([found]) => !found).map(([, name]) => name);
    if (missing.length) throw new Error(`The sign-in page lacks ${missing.join(', ')}.`);
    const sample = sampleText(page) ?? ['Disconnect account'].find(text => containsText(page, text));
    if (sample) throw new Error(`The signed-out page shows "${sample}".`);
  }, 'signed-out sign-in form');

  await step('go to the background with Back and return', async () => {
    const pid = runningId();
    const before = await look('the sign-in form', nodes => centreOf(nodes, SIGN_IN) && visibleText(nodes).join('\n'), { toward: 'up' });
    shell('input keyevent KEYCODE_BACK', { say: true });
    const other = await until('another app in front', () => {
      const front = inFront();
      if (!front?.package || front.package === id) throw new Error(`In front: ${windowName(front)}`);
      return screen().every(node => node.package !== id) && windowName(front, findHome().package);
    }, 60);
    console.log(`  in front after Back: ${other}`);
    expectSameProcess(pid, 'after Back');
    open(MAIN_ENTRY);
    await look('the same screen as before Back', nodes => visibleText(nodes).join('\n') === before);
    expectSameProcess(pid, 'after returning');
  }, 'Back and return');

  await step('close the app', async () => {
    runningId();
    await tap('Close app', { toward: 'up' });
    await until('the process to end', () => processId() === '', 60);
  }, 'Close app ends the process');

  console.log(`\nPASS: ${passed.join('; ')}.`);
  console.log('No Rivian account was used. Real sign-in, live updates and remembered sign-in need owner acceptance on a device.');
  console.log('This ran on one device; it says nothing about other Android versions, phones or real vehicles.');
}

main(async () => {
  const options = smokeOptions(process.argv.slice(2));
  if (!existsSync(adb)) throw new Error('Set ANDROID_HOME to an Android SDK with platform-tools.');
  const apk = path.resolve(findApk({ named: options.apk, directories: [path.join(root, 'dist/android'), path.join(root, 'mobile/gen/android/app/build/outputs/apk/universal/release')] }));
  const badging = parseBadging(call(newestBuildTool('aapt2'), ['dump', 'badging', apk]));
  id = badging.applicationId;
  console.log(`APK ${apk}\n  ${id} ${badging.versionName}; launcher entries: ${badging.activities.join(', ') || '(none listed)'}`);
  try {
    if (options.startEmulator) await startEmulator();
    await smoke(apk);
  } catch (error) {
    // Before anything is cleaned up, and never in place of the failure itself.
    try { diagnose(error, path.resolve(options.diagnostics ?? path.join(root, 'dist/android-smoke-diagnostics'))); }
    catch (problem) { console.error(`The diagnostics are incomplete: ${problem.message}`); }
    throw new Error(`Smoke test failed at step: ${current}`);
  } finally {
    if (!emulator) { try { restoreClock(); } catch (error) { console.error(error.message); } }
    await stopEmulator();
  }
});
