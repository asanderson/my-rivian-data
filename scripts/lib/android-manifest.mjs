// The manifest inside a built APK. Libraries add entries when Gradle merges
// manifests, so the source manifest does not say what is in the package. Everything
// found must be on the list below; anything else stops packaging.

export const APPLICATION_ID = 'org.myriviandata.app';
export const applicationIdOf = channel => (channel === 'release' ? APPLICATION_ID : `${APPLICATION_ID}.dev`);

/** The names under the two launcher icons. */
export const launcherLabels = channel => (channel === 'release'
  ? { account: 'My Rivian Data', sample: 'My Rivian Data (Sample)' }
  : { account: 'My Rivian Data Dev', sample: 'My Rivian Data Dev (Sample)' });

/** The Android versions of app/build.gradle.kts. */
export const SDK = { min: 24, target: 37 };

const ANDROID = 'http://schemas.android.com/apk/res/android:';

/**
 * Android reads an attribute by its resource ID, not by its name: `theme` with the ID of
 * `debuggable` makes an app debuggable. These are the IDs of the attributes allowed below.
 */
const ATTRIBUTE_IDS = {
  'android:allowBackup': 0x01010280, 'android:appComponentFactory': 0x0101057a, 'android:authorities': 0x01010018,
  'android:compileSdkVersion': 0x01010572, 'android:compileSdkVersionCodename': 0x01010573, 'android:configChanges': 0x0101001f,
  'android:dataExtractionRules': 0x0101063e, 'android:directBootAware': 0x01010505, 'android:enabled': 0x0101000e,
  'android:excludeFromRecents': 0x01010017, 'android:exported': 0x01010010, 'android:extractNativeLibs': 0x010104ea,
  'android:fullBackupContent': 0x010104eb, 'android:icon': 0x01010002, 'android:label': 0x01010001, 'android:launchMode': 0x0101001d,
  'android:minSdkVersion': 0x0101020c, 'android:name': 0x01010003, 'android:noHistory': 0x0101022d, 'android:permission': 0x01010006,
  'android:process': 0x01010011, 'android:protectionLevel': 0x01010009, 'android:targetActivity': 0x01010202,
  'android:targetSdkVersion': 0x01010270, 'android:theme': 0x01010000, 'android:usesCleartextTraffic': 0x010104ec,
  'android:value': 0x01010024, 'android:versionCode': 0x0101021b, 'android:versionName': 0x0101021c,
};

/** Strings stay strings; a resource is `{ reference }`, so it never equals a string, a number or a boolean. */
function valueOf(text) {
  const string = text.match(/^"(.*)" \(Raw: ".*"\)$/);
  if (string) return string[1];
  if (text === 'true' || text === 'false') return text === 'true';
  if (/^(?:\d+|0x[0-9a-f]+)$/.test(text)) return Number(text);
  if (/^@0x[0-9a-f]+$/.test(text)) return { reference: text.slice(1) };
  return { unread: text };
}

/** Output of: aapt2 dump xmltree --file AndroidManifest.xml FILE.apk. Elements are nested by indentation. */
export function parseManifest(output) {
  const document = { name: '', depth: -1, attributes: {}, ids: {}, children: [] };
  const open = [document];
  for (const line of output.split(/\r?\n/)) {
    if (line.trim() === '' || /^ *N: \w+=\S+ \(line=\d+\)$/.test(line)) continue;
    const [, indent, kind, rest] = line.match(/^( *)([EA]): (.+)$/) ?? [];
    const element = kind === 'E' && rest.match(/^(\S+) \(line=\d+\)$/);
    const attribute = kind === 'A' && rest.match(/^([^\s=(]+)(?:\((0x[0-9a-f]+)\))?=(.*)$/);
    if (element) {
      while (open.at(-1).depth >= indent.length) open.pop();
      const added = { name: element[1], depth: indent.length, attributes: {}, ids: {}, children: [] };
      open.at(-1).children.push(added);
      open.push(added);
    } else if (attribute && open.length > 1 && indent.length > open.at(-1).depth) {
      const name = attribute[1].startsWith(ANDROID) ? `android:${attribute[1].slice(ANDROID.length)}` : attribute[1];
      const { attributes, ids } = open.at(-1);
      if (Object.hasOwn(attributes, name)) throw new Error(`The APK manifest gives ${name} twice on one element.`);
      attributes[name] = valueOf(attribute[3]);
      if (attribute[2]) ids[name] = Number(attribute[2]);
    } else throw new Error(`Unreadable line in the APK manifest: ${line.slice(0, 200)}`);
  }
  if (document.children.length !== 1 || document.children[0].name !== 'manifest') throw new Error('Cannot read the APK manifest.');
  return document.children[0];
}

const MAIN = 'org.myriviandata.app.MainActivity';
const launcher = [{ actions: ['android.intent.action.MAIN'], categories: ['android.intent.category.LAUNCHER'] }];
const PROFILE_ACTIONS = ['INSTALL_PROFILE', 'SKIP_FILE', 'SAVE_PROFILE', 'BENCHMARK_OPERATION'];
const INITIALIZERS = ['androidx.emoji2.text.EmojiCompatInitializer', 'androidx.lifecycle.ProcessLifecycleInitializer', 'androidx.profileinstaller.ProfileInstallerInitializer'];
/** Any resource reference. */
const RESOURCE = Symbol('a resource');

/** `required` attributes have exactly these values; `cosmetic` ones may have any; no other attribute is allowed. */
const components = (id, labels) => [
  { kind: 'activity', name: MAIN, filters: launcher,
    required: { 'android:exported': true, 'android:label': labels.account }, cosmetic: ['android:launchMode', 'android:configChanges', 'android:theme'] },
  { kind: 'activity-alias', name: 'org.myriviandata.app.SampleLauncher', filters: launcher,
    required: { 'android:exported': true, 'android:label': labels.sample, 'android:targetActivity': MAIN }, cosmetic: [] },
  { kind: 'activity', name: 'org.myriviandata.app.RestartActivity', filters: [],
    required: { 'android:exported': false, 'android:process': ':restart' }, cosmetic: ['android:theme', 'android:excludeFromRecents', 'android:noHistory'] },
  { kind: 'provider', name: 'androidx.startup.InitializationProvider', filters: [], initializers: INITIALIZERS,
    required: { 'android:exported': false, 'android:authorities': `${id}.androidx-startup` }, cosmetic: [] },
  { kind: 'receiver', name: 'androidx.profileinstaller.ProfileInstallReceiver',
    filters: PROFILE_ACTIONS.map(action => ({ actions: [`androidx.profileinstaller.action.${action}`], categories: [] })),
    required: { 'android:exported': true, 'android:permission': 'android.permission.DUMP', 'android:enabled': true, 'android:directBootAware': false }, cosmetic: [] },
];

const show = value => (value === undefined ? 'not set' : value === RESOURCE ? 'a resource' : typeof value === 'object' ? value.reference ?? value.unread : JSON.stringify(value));
const same = (actual, expected) => (expected === RESOURCE ? Number(actual?.reference) > 0 : actual === expected);
const nameOf = element => element.attributes['android:name'];

const hex = id => (id === undefined ? 'no ID' : `the ID 0x${id.toString(16).padStart(8, '0')}`);

/** `required` attributes must have these values, `cosmetic` ones may be there, and there may be no other. */
function checkAttributes(problems, element, where, required, cosmetic = []) {
  for (const [name, expected] of Object.entries(required)) {
    const actual = element.attributes[name];
    if (!same(actual, expected)) problems.push(`${where}: ${name} is ${show(actual)}, expected ${show(expected)}`);
  }
  for (const [name, value] of Object.entries(element.attributes)) {
    if (!Object.hasOwn(required, name) && !cosmetic.includes(name)) problems.push(`${where}: unexpected ${name}=${show(value)}`);
    else if (element.ids[name] !== ATTRIBUTE_IDS[name]) problems.push(`${where}: ${name} has ${hex(element.ids[name])}, expected ${hex(ATTRIBUTE_IDS[name])}`);
  }
}

/** Reports children of other kinds than `allowed`. Returns the children of one kind. */
function checkChildren(problems, element, where, allowed) {
  for (const child of element.children) {
    if (!allowed.includes(child.name)) problems.push(`${where}: unexpected ${child.name} ${show(nameOf(child))}`);
  }
  return kind => element.children.filter(child => child.name === kind);
}

/** An element with these attributes only and nothing inside. */
function checkLeaf(problems, element, where, required) {
  checkChildren(problems, element, where, []);
  checkAttributes(problems, element, where, required);
}

/**
 * Finds one element for each expected name and reports what is missing and what is
 * left over, a second element of the same name included. Returns `[name, element]` pairs.
 */
function matchByName(problems, found, expected, what) {
  const left = [...found], matched = [];
  for (const name of expected) {
    const index = left.findIndex(element => nameOf(element) === name);
    if (index < 0) problems.push(`missing ${what} ${name}`);
    else matched.push([name, left.splice(index, 1)[0]]);
  }
  for (const element of left) {
    problems.push(`unexpected ${what} ${show(nameOf(element))}${element.attributes['android:exported'] === true ? ' (exported)' : ''}`);
  }
  return matched;
}

function checkPermissions(problems, top, internal) {
  const requested = matchByName(problems, top('uses-permission'), ['android.permission.INTERNET', internal], 'requested permission');
  for (const [name, element] of requested) checkLeaf(problems, element, name, { 'android:name': name });
  // 2 is protectionLevel "signature".
  const declared = matchByName(problems, top('permission'), [internal], 'declared permission');
  for (const [name, element] of declared) checkLeaf(problems, element, name, { 'android:name': name, 'android:protectionLevel': 2 });
}

/** The actions and categories of one intent filter. Anything else in it, such as a link, is reported. */
function readFilter(problems, filter, component) {
  const where = `intent filter of ${component}`;
  checkAttributes(problems, filter, where, {});
  const part = checkChildren(problems, filter, where, ['action', 'category']);
  for (const child of filter.children) checkLeaf(problems, child, where, { 'android:name': nameOf(child) });
  return { actions: part('action').map(nameOf), categories: part('category').map(nameOf) };
}

const sameFilters = (actual, expected) => {
  const sorted = filters => JSON.stringify(filters.map(filter => JSON.stringify(filter)).sort());
  return sorted(actual) === sorted(expected);
};

/** One activity, alias, provider or receiver against its entry in `components`. */
function checkComponent(problems, element, { name, filters, required, cosmetic, initializers = [] }) {
  checkAttributes(problems, element, name, { 'android:name': name, ...required }, cosmetic);
  const inside = checkChildren(problems, element, name, initializers.length > 0 ? ['intent-filter', 'meta-data'] : ['intent-filter']);
  for (const [initializer, entry] of matchByName(problems, inside('meta-data'), initializers, 'startup initializer')) {
    checkLeaf(problems, entry, initializer, { 'android:name': initializer, 'android:value': 'androidx.startup' });
  }
  const actual = inside('intent-filter').map(filter => readFilter(problems, filter, name));
  if (!sameFilters(actual, filters)) problems.push(`${name}: unexpected intent filters ${JSON.stringify(actual)}`);
}

function checkApplication(problems, application, id, labels) {
  checkAttributes(problems, application, 'application', {
    'android:label': labels.account, 'android:allowBackup': false, 'android:fullBackupContent': false, 'android:dataExtractionRules': RESOURCE,
    'android:usesCleartextTraffic': false, 'android:extractNativeLibs': false, 'android:appComponentFactory': 'androidx.core.app.CoreComponentFactory',
  }, ['android:theme', 'android:icon']);
  const expected = components(id, labels);
  const kinds = [...new Set(expected.map(component => component.kind))];
  const inside = checkChildren(problems, application, 'application', kinds);
  for (const kind of kinds) {
    const wanted = new Map(expected.filter(component => component.kind === kind).map(component => [component.name, component]));
    for (const [name, element] of matchByName(problems, inside(kind), [...wanted.keys()], kind)) checkComponent(problems, element, wanted.get(name));
  }
}

/** Everything about the manifest that is not on the list, as sentences. */
export function manifestProblems(manifest, channel) {
  const id = applicationIdOf(channel), problems = [];
  checkAttributes(problems, manifest, 'manifest', { package: id }, ['android:versionCode', 'android:versionName', 'android:compileSdkVersion', 'android:compileSdkVersionCodename',
    'platformBuildVersionCode', 'platformBuildVersionName']);
  const top = checkChildren(problems, manifest, 'manifest', ['uses-sdk', 'uses-permission', 'permission', 'application']);
  for (const kind of ['uses-sdk', 'application']) {
    if (top(kind).length !== 1) problems.push(`${top(kind).length} ${kind} elements, expected 1`);
  }
  for (const element of top('uses-sdk')) checkLeaf(problems, element, 'uses-sdk', { 'android:minSdkVersion': SDK.min, 'android:targetSdkVersion': SDK.target });
  checkPermissions(problems, top, `${id}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`);
  for (const element of top('application')) checkApplication(problems, element, id, launcherLabels(channel));
  return problems;
}

/** The identity the manifest gives. Throws unless everything in it is on the list. */
export function checkManifest(manifest, channel) {
  const problems = manifestProblems(manifest, channel);
  if (problems.length > 0) throw new Error(`The merged manifest of the APK is not the expected one for a ${channel} build:\n${problems.map(problem => `  ${problem}`).join('\n')}`);
  return { applicationId: manifest.attributes.package, versionCode: manifest.attributes['android:versionCode'], versionName: manifest.attributes['android:versionName'],
    minSdk: SDK.min, targetSdk: SDK.target, labels: launcherLabels(channel) };
}
