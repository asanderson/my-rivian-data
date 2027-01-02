// What the emulator smoke test reads: the screen dump, the installed package,
// the WebView provider, the APK and the device log. No device is used here.
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

/** The interface stops at a notice on an older one: see `interfaceSupported` in ui/src/host.ts. */
export const MINIMUM_WEBVIEW = 116;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = text => text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_all, hex, decimal, name) =>
  name ? ENTITIES[name.toLowerCase()] : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(decimal)));
const plain = text => text.replace(/\s+/g, ' ').trim();
const wanted = text => {
  const value = plain(text);
  if (!value) throw new Error('Cannot look for an empty text.');
  return value;
};

/** Every node of a `uiautomator dump` file, in document order. The first is the window. */
export function parseScreen(xml) {
  const nodes = [...xml.matchAll(/<node\b((?:\s+[\w:-]+="[^"]*")*)\s*\/?>/g)].map(([, attributes]) => {
    const row = Object.fromEntries([...attributes.matchAll(/([\w:-]+)="([^"]*)"/g)].map(match => [match[1], decode(match[2])]));
    const edges = row.bounds?.match(/^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/)?.slice(1).map(Number);
    return {
      text: row.text ?? '', description: row['content-desc'] ?? '', id: row['resource-id'] ?? '', class: row.class ?? '', package: row.package ?? '',
      clickable: row.clickable === 'true', password: row.password === 'true',
      bounds: edges ? { left: edges[0], top: edges[1], right: edges[2], bottom: edges[3] } : undefined,
    };
  });
  if (!nodes.length) throw new Error(`This is not a screen dump: ${xml.slice(0, 200)}`);
  return nodes;
}

const labels = node => [plain(node.text), plain(node.description)];

/** A node says exactly this. */
export function hasText(nodes, text) {
  const value = wanted(text);
  return nodes.some(node => labels(node).includes(value));
}

/** A node says this, possibly among other words. */
export function containsText(nodes, text) {
  const value = wanted(text);
  return nodes.some(node => labels(node).some(label => label.includes(value)));
}

/** The screen reads this, even if a WebView splits the sentence over several nodes. */
export function readsAcross(nodes, text) {
  const close = value => value.replace(/\s+/g, '');
  return close(nodes.map(node => node.text || node.description).join('')).includes(close(wanted(text)));
}

/** What the sample notice says after its first words, which the page title repeats: ui/src/main.tsx. */
const SAMPLE_NOTICE = 'Sample vehicles and data only.';
export const SAMPLE_VEHICLE = 'Demo R1T';
export const SIGN_IN = 'Connect your Rivian account';

/** The sample page: its own notice, not only its title, and the first sample vehicle. */
export function sampleShown(nodes) {
  return containsText(nodes, SAMPLE_NOTICE) && containsText(nodes, SAMPLE_VEHICLE);
}

/** The first text on screen that belongs to sample mode. The page title counts. */
export function sampleText(nodes) {
  return ['Offline demo', SAMPLE_NOTICE, SAMPLE_VEHICLE].find(text => containsText(nodes, text));
}

/** A control this close to the edge of the page's visible area, in pixels, may be cut off there. */
const EDGE = 16;

/** Where a page shows: the web views' common area, clear of the system bars; otherwise the window. */
function visibleArea(nodes) {
  const web = nodes.filter(node => node.class === 'android.webkit.WebView' && node.bounds).map(node => node.bounds);
  const areas = web.length ? web : [nodes[0]?.bounds].filter(Boolean);
  return areas.length ? { left: Math.max(...areas.map(area => area.left)), top: Math.max(...areas.map(area => area.top)),
    right: Math.min(...areas.map(area => area.right)), bottom: Math.min(...areas.map(area => area.bottom)), page: web.length > 0 } : undefined;
}

/**
 * The first node labelled exactly `label` that is at least partly in view: its
 * bounds, its centre and the visible area. A WebView can list content that is scrolled
 * out of view, without bounds of its own or flattened at the edge; those nodes are
 * passed over. Content that is partly out of view has the bounds of the part that
 * shows, so its full size is unknown. `hidden` then says where the rest may be: 'up'
 * or 'down' the page. Native windows do not scroll, so nothing is hidden there.
 */
export function placeOf(nodes, label, { ignoreCase = false } = {}) {
  const form = value => ignoreCase ? value.toLowerCase() : value;
  const value = form(wanted(label));
  const area = visibleArea(nodes);
  for (const { bounds, ...node } of nodes) {
    if (!area || !bounds || !labels(node).some(text => form(text) === value)) continue;
    const centre = { x: Math.round((bounds.left + bounds.right) / 2), y: Math.round((bounds.top + bounds.bottom) / 2) };
    if (bounds.right - bounds.left < 10 || bounds.bottom - bounds.top < 10 || centre.x <= area.left || centre.x >= area.right || centre.y <= area.top || centre.y >= area.bottom) continue;
    const hidden = !area.page ? undefined : bounds.top < area.top + EDGE ? 'up' : bounds.bottom > area.bottom - EDGE ? 'down' : undefined;
    return { bounds, centre, area, hidden };
  }
  return undefined;
}

export function centreOf(nodes, label, options) {
  return placeOf(nodes, label, options)?.centre;
}

const opposite = way => way === 'down' ? 'up' : 'down';

/**
 * Which way to look next on a page, given each view in turn: on in the same direction,
 * and back once a drag has changed nothing, because the page ends there.
 */
export function pageWalk(toward) {
  let way = toward;
  let before;
  return view => {
    if (view === before) way = opposite(way);
    before = view;
    return way;
  };
}

/**
 * Bring a control clear of the edges of the visible area. `find(way)` waits for it, looking
 * that way, and gives its place, the whole view as text, and whether it had to be searched
 * for; `drag(way)` moves the page.
 *
 * A position counts only when two reads in a row are identical. A control can stay at the
 * edge because the page ends there: then drags toward it move nothing. Ignored drags look
 * the same, so a drag the other way first has to show that the page does move.
 */
export async function reach(label, { find, drag, toward, drags = 12 }) {
  const settled = async way => {
    let last = await find(way);
    let searched = last.searched;
    for (let read = 0; read < 8; read += 1) {
      const next = await find(way);
      searched ||= next.searched;
      if (next.view === last.view) return { ...next, searched };
      last = next;
    }
    throw new Error(`The page with "${label}" does not come to rest: ${describePlace(last.place)}`);
  };
  let seen = await settled(toward);
  let still = 0;
  let moves = false;
  for (let count = 0; seen.place.hidden; count += 1) {
    if (still === 2 && moves) return { ...seen.place, atPageEnd: true };
    if (count === drags) throw new Error(`Cannot bring "${label}" fully into view in ${drags} drags: ${describePlace(seen.place)}`);
    const testing = still === 2;
    const way = testing ? opposite(seen.place.hidden) : seen.place.hidden;
    await drag(way);
    const next = await settled(seen.place.hidden);
    const moved = next.view !== seen.view || next.searched;
    if (testing && !moved) throw new Error(`"${label}" is cut off and the page does not move: ${describePlace(seen.place)}`);
    if (testing) moves = true;
    still = moved ? 0 : still + 1;
    seen = next;
  }
  return seen.place;
}

/** For the log: where a control was, and the visible area it was judged against. */
export function describePlace({ bounds, area }) {
  const corners = ({ left, top, right, bottom }) => `[${left},${top}][${right},${bottom}]`;
  return `bounds ${corners(bounds)}, visible area ${corners(area)}`;
}

/** Each text and description once, for the log of a failed run. */
export function visibleText(nodes, limit = 80, length = 120) {
  return [...new Set(nodes.flatMap(labels).filter(Boolean))].slice(0, limit).map(text => text.slice(0, length));
}

/** Output of: dumpsys package ID. Version, flags and requested permissions of that one package. */
export function packageFacts(output, id) {
  const lines = output.split(/\r?\n/);
  const start = lines.findIndex(line => line.startsWith(`  Package [${id}]`));
  if (start < 0) throw new Error(`dumpsys package does not describe ${id}: ${output.slice(0, 200)}`);
  const length = lines.slice(start + 1).findIndex(line => /^ {0,2}\S/.test(line));
  const section = lines.slice(start + 1, length < 0 ? undefined : start + 1 + length);
  const flags = [...new Set(section.map(line => line.match(/^\s*(?:flags|pkgFlags)=\[([^\]]*)\]/)?.[1]).filter(Boolean).flatMap(list => list.trim().split(/\s+/)).filter(Boolean))];
  if (!flags.length) throw new Error(`dumpsys package shows no package flags for ${id}.`);
  const heading = section.findIndex(line => /^\s*requested permissions:\s*$/.test(line));
  const permissions = [];
  for (const line of heading < 0 ? [] : section.slice(heading + 1)) {
    const name = line.match(/^ {6,}([\w.]+)(?::.*)?\s*$/)?.[1];
    if (!name) break;
    permissions.push(name);
  }
  const field = (name, value) => section.map(line => line.match(new RegExp(`^\\s*${name}=(${value})(?:\\s|$)`))?.[1]).find(Boolean);
  const protection = output.match(new RegExp(`^ +(${id.replaceAll('.', '\\.')}[\\w.]+): prot=(\\S+)`, 'm'));
  return { versionName: field('versionName', '\\S+'), versionCode: field('versionCode', '\\d+'), flags, permissions, ownProtection: protection?.[2] };
}

/**
 * The app may ask for network access and nothing else. Its second permission is its own:
 * the AndroidX library declares it for receivers that no other app may reach.
 */
export function requirePermissions({ permissions, ownProtection }, id) {
  const expected = ['android.permission.INTERNET', `${id}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`];
  if ([...permissions].sort().join(' ') !== [...expected].sort().join(' ')) {
    throw new Error(`Expected the permissions ${expected.join(' and ')}, found: ${permissions.join(', ') || 'none'}.`);
  }
  if (!/^signature(?:\||$)/.test(ownProtection ?? '')) throw new Error(`The app's own permission must be for its signer only; its protection level is ${ownProtection ?? 'not shown'}.`);
}

/** The installed package must carry the version of this source, in both of its forms. */
export function requireVersion(facts, { version, versionCode }) {
  if (facts.versionName !== version || facts.versionCode !== String(versionCode)) {
    throw new Error(`The installed package is version ${facts.versionName ?? '(none)'} with code ${facts.versionCode ?? '(none)'}; this source is ${version} with code ${versionCode}.`);
  }
}

/**
 * What a failed run may collect. A device this script did not start can be someone's
 * own, and an app already on it can be signed in: nothing is read there until this run
 * has installed the app itself, and then only what concerns the app.
 */
export function collectable({ startedEmulator, installed }) {
  return startedEmulator ? 'everything' : installed ? 'app' : 'nothing';
}

/** The area named in the page's breadcrumb. It is page state: a reload goes back to Overview. */
export function openArea(nodes) {
  const texts = nodes.map(node => labels(node).find(Boolean)).filter(Boolean);
  const at = texts.indexOf('Your workspace');
  return at < 0 ? undefined : texts[at + 1];
}

/** Output of: dumpsys activity recents. Whether the app still has a task there. */
export function inRecents(output, id) {
  if (!/recent tasks/i.test(output)) throw new Error(`Cannot read the recent tasks: ${output.trim().slice(0, 200) || '(no answer)'}`);
  return [...output.matchAll(/Task\{\S+ #\d+ [^}]*?\bA=\d+:([\w.]+)/g)].some(match => match[1] === id);
}

/**
 * How one process of the app ended, from the device log. Close app kills its own process,
 * so the log of a good end has signal 9 and "has died"; neither says that it crashed. A
 * crash is an uncaught exception, a fatal signal, another exit, or the system's decision.
 */
export function processEnd(output, id, pid) {
  const lines = output.split(/\r?\n/);
  const wrote = line => line.match(/^\S+ \S+ +(\d+) /)?.[1] === pid;
  const exits = lines.filter(line => new RegExp(` Zygote *: Process ${pid} exited `).test(line));
  const crash = lines.find(line => wrote(line) && (/ E AndroidRuntime: FATAL EXCEPTION/.test(line) || / F libc *: Fatal signal/.test(line))
    || / F DEBUG *: /.test(line) && new RegExp(`\\bpid: ${pid},`).test(line)
    || new RegExp(` ActivityManager: (?:ANR in ${id.replaceAll('.', '\\.')}|Killing ${pid}:.*(?:crash|anr|error))`, 'i').test(line))
    ?? exits.find(line => !/ exited (?:due to signal 9\b|cleanly \(0\))/.test(line));
  return { crash, exit: exits[0] };
}

/** Do every task, whatever happens to the others; the problems they had. */
export async function attemptAll(tasks) {
  const problems = [];
  for (const task of tasks) try { await task(); } catch (error) { problems.push(error.message); }
  return problems;
}

/**
 * The last line of a run that passed. A step that was skipped has no clause and is named.
 * On an emulator the run started there is no reason to skip one, so that is an error.
 */
export function passLine({ passed, skipped, startedEmulator }) {
  if (skipped.length && startedEmulator) throw new Error(`Not passed: skipped on the run's own emulator: ${skipped.join('; ')}.`);
  return `PASS: ${passed.join('; ')}.${skipped.length ? ` Skipped: ${skipped.join('; ')}.` : ''}`;
}

/** Whether this is an emulator: the run started it, or one of its two properties says so. */
export function isEmulator({ startedEmulator, properties }) {
  return startedEmulator || properties.some(value => value.trim() === '1');
}

/** The log lines that the app's own processes wrote, and those that name the app. */
export function appLog(output, id) {
  const lines = output.split(/\r?\n/);
  const own = new Set(lines.map(line => line.match(/ Start proc (\d+):([\w.]+)(?::\w+)?\//)).filter(match => match?.[2] === id).map(match => match[1]));
  const names = new RegExp(`${id.replaceAll('.', '\\.')}(?!\\w)`);
  return lines.filter(line => own.has(line.match(/^\S+ \S+ +(\d+) /)?.[1]) || names.test(line));
}

/** Output of: dumpsys webviewupdate */
export function webViewProvider(output) {
  const found = output.match(/Current WebView package \(name, version\): \(([\w.]+), ((\d+)[^)\s]*)\)/);
  if (!found) throw new Error(`Cannot read the WebView version: ${output.slice(0, 400)}`);
  const major = Number(found[3]);
  return { name: found[1], version: found[2], major, supported: major >= MINIMUM_WEBVIEW };
}

/** Output of: dumpsys window. The window that receives keys; undefined while none does. */
export function focusedWindow(output) {
  const title = output.match(/^\s*mCurrentFocus=Window\{\S+ u\d+ ([^}\r\n]+)\}/m)?.[1];
  return title && { title, package: title.includes('/') ? title.split('/')[0] : '' };
}

/**
 * Output of: cmd package resolve-activity --brief for the home category. Until a new
 * device has set itself up, a stand-in answers: the emulator image's own setup, the
 * settings app's empty page, or the chooser between several. It leaves no home screen.
 */
export function homeActivity(output) {
  const component = output.match(/^\s*([\w.]+\/[\w.$]+)\s*$/m)?.[1];
  if (!component) throw new Error(`Cannot read the home activity: ${output.trim().slice(0, 200) || '(no answer)'}`);
  const [name, activity] = component.split('/');
  return { component, package: name, standIn: name === 'android' || /setup/i.test(name) || activity.endsWith('FallbackHome') };
}

/** Output of: aapt2 dump badging FILE.apk */
export function parseBadging(output) {
  const identity = output.match(/^package: name='([^']+)' versionCode='\d+' versionName='([^']+)'/m);
  if (!identity) throw new Error('Cannot read the APK identity.');
  return { applicationId: identity[1], versionName: identity[2], activities: [...output.matchAll(/^launchable-activity: name='([^']+)'/gm)].map(match => match[1]) };
}

/**
 * The last device log lines about the app, its WebView or its native code. Every
 * `uiautomator` and `am` call starts a runtime of its own and logs that, so from
 * AndroidRuntime only errors count: a crash is one.
 */
export function relevantLog(output, id, limit = 60) {
  return output.split(/\r?\n/).filter(line => {
    const [, level, tag = ''] = line.match(/^\S+ \S+ +\d+ +\d+ ([VDIWEFA]) ([^:]*)/) ?? [];
    return line.includes(id) || /chromium|RustStdoutStderr|Tauri|WebView/i.test(tag) || tag.trim() === 'AndroidRuntime' && /[EFA]/.test(level);
  }).slice(-limit);
}

/** What the About panel may show: `-dirty` only while tracked files are changed. See `sourceRevision`. */
export function acceptedRevisions(head, changes) {
  const revision = head.trim();
  if (!revision) throw new Error('Cannot read the source revision.');
  return changes.trim() ? [revision, `${revision}-dirty`] : [revision];
}

/** The APK named on the command line, or the only one in the first of these directories that exists. */
export function findApk({ named, directories }) {
  if (named !== undefined) {
    if (!existsSync(named)) throw new Error(`No APK at ${named}.`);
    return named;
  }
  const directory = directories.find(candidate => existsSync(candidate));
  const found = directory ? readdirSync(directory).filter(name => name.endsWith('.apk')) : [];
  if (found.length !== 1) {
    throw new Error(`Expected exactly one APK in ${directory ?? 'either directory'}, found ${found.length}. Looked in ${directories.join(', then ')}. Build one with node scripts/android-build.mjs, or name it with --apk PATH.`);
  }
  return path.join(directory, found[0]);
}

export function smokeOptions(args) {
  const usage = problem => new Error(`${problem}\nUsage: node scripts/android-smoke.mjs [--start-emulator] [--apk PATH] [--diagnostics DIR]`);
  const options = { startEmulator: false };
  for (let index = 0; index < args.length; index += 1) {
    const name = args[index];
    if (name === '--start-emulator') options.startEmulator = true;
    else if (name === '--apk' || name === '--diagnostics') {
      const value = args[index += 1];
      if (!value || value.startsWith('--')) throw usage(`${name} needs a value.`);
      if (options[name.slice(2)] !== undefined) throw usage(`${name} is given twice.`);
      options[name.slice(2)] = value;
    } else throw usage(`Unknown argument: ${name}.`);
  }
  return options;
}
