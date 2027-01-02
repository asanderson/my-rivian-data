// The manifest inside a built APK. Libraries add entries when Gradle merges
// manifests, so the source manifest does not say what is in the package. Everything
// found must be on the list below; anything else stops packaging.

export const APPLICATION_ID = 'org.myriviandata.app';
export const applicationIdOf = channel => (channel === 'release' ? APPLICATION_ID : `${APPLICATION_ID}.dev`);

/** The names under the two launcher icons. */
export const launcherLabels = channel => (channel === 'release'
  ? { account: 'My Rivian Data', sample: 'My Rivian Data (Sample)' }
  : { account: 'My Rivian Data Dev', sample: 'My Rivian Data Dev (Sample)' });

const ANDROID = 'http://schemas.android.com/apk/res/android:';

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
  const document = { name: '', depth: -1, attributes: {}, children: [] };
  const open = [document];
  for (const line of output.split(/\r?\n/)) {
    if (line.trim() === '' || /^ *N: \w+=\S+ \(line=\d+\)$/.test(line)) continue;
    const [, indent, kind, rest] = line.match(/^( *)([EA]): (.+)$/) ?? [];
    const element = kind === 'E' && rest.match(/^(\S+) \(line=\d+\)$/);
    const attribute = kind === 'A' && rest.match(/^([^\s=(]+)(?:\(0x[0-9a-f]+\))?=(.*)$/);
    if (element) {
      while (open.at(-1).depth >= indent.length) open.pop();
      const added = { name: element[1], depth: indent.length, attributes: {}, children: [] };
      open.at(-1).children.push(added);
      open.push(added);
    } else if (attribute && open.length > 1 && indent.length > open.at(-1).depth) {
      const name = attribute[1].startsWith(ANDROID) ? `android:${attribute[1].slice(ANDROID.length)}` : attribute[1];
      const { attributes } = open.at(-1);
      if (Object.hasOwn(attributes, name)) throw new Error(`The APK manifest gives ${name} twice on one element.`);
      attributes[name] = valueOf(attribute[2]);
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

/** Everything about the manifest that is not on the list, as sentences. */
export function manifestProblems(manifest, channel) {
  const id = applicationIdOf(channel), internal = `${id}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`;
  const problems = [];
  const attributes = (element, where, required, cosmetic = []) => {
    for (const [name, expected] of Object.entries(required)) {
      const actual = element.attributes[name];
      if (!same(actual, expected)) problems.push(`${where}: ${name} is ${show(actual)}, expected ${show(expected)}`);
    }
    for (const [name, value] of Object.entries(element.attributes)) {
      if (!Object.hasOwn(required, name) && !cosmetic.includes(name)) problems.push(`${where}: unexpected ${name}=${show(value)}`);
    }
  };
  const children = (element, where, allowed) => {
    for (const child of element.children) if (!allowed.includes(child.name)) problems.push(`${where}: unexpected ${child.name} ${show(nameOf(child))}`);
    return name => element.children.filter(child => child.name === name);
  };
  /** Matches elements to expected names one to one and reports what is left over on either side. */
  const pair = (found, expected, what) => {
    const left = [...found];
    const pairs = expected.map(name => {
      const index = left.findIndex(element => nameOf(element) === name);
      if (index < 0) problems.push(`missing ${what} ${name}`);
      return index < 0 ? undefined : left.splice(index, 1)[0];
    });
    for (const element of left) problems.push(`unexpected ${what} ${show(nameOf(element))}${element.attributes['android:exported'] === true ? ' (exported)' : ''}`);
    return pairs;
  };

  attributes(manifest, 'manifest', { package: id }, ['android:versionCode', 'android:versionName', 'android:compileSdkVersion', 'android:compileSdkVersionCodename',
    'platformBuildVersionCode', 'platformBuildVersionName']);
  const top = children(manifest, 'manifest', ['uses-sdk', 'uses-permission', 'permission', 'application']);
  for (const element of top('uses-sdk')) {
    children(element, 'uses-sdk', []);
    attributes(element, 'uses-sdk', {}, ['android:minSdkVersion', 'android:targetSdkVersion']);
  }
  const requested = ['android.permission.INTERNET', internal];
  pair(top('uses-permission'), requested, 'requested permission').forEach((element, index) => {
    if (element) { children(element, requested[index], []); attributes(element, requested[index], { 'android:name': requested[index] }); }
  });
  const [declared] = pair(top('permission'), [internal], 'declared permission');
  // 2 is protectionLevel "signature".
  if (declared) { children(declared, internal, []); attributes(declared, internal, { 'android:name': internal, 'android:protectionLevel': 2 }); }

  if (top('application').length !== 1) return [...problems, `${top('application').length} application elements, expected 1`];
  const [application] = top('application'), labels = launcherLabels(channel), expected = components(id, labels);
  attributes(application, 'application', {
    'android:label': labels.account, 'android:allowBackup': false, 'android:fullBackupContent': false, 'android:dataExtractionRules': RESOURCE, 'android:usesCleartextTraffic': false,
  }, ['android:theme', 'android:icon', 'android:extractNativeLibs', 'android:appComponentFactory']);
  const kinds = [...new Set(expected.map(component => component.kind))];
  const inside = children(application, 'application', kinds);
  for (const kind of kinds) {
    const wanted = expected.filter(component => component.kind === kind);
    pair(inside(kind), wanted.map(component => component.name), kind).forEach((element, index) => {
      if (!element) return;
      const { name, filters, required, cosmetic, initializers = [] } = wanted[index];
      attributes(element, name, { 'android:name': name, ...required }, cosmetic);
      const within = children(element, name, ['intent-filter', ...(initializers.length ? ['meta-data'] : [])]);
      pair(within('meta-data'), initializers, 'startup initializer').forEach((entry, position) => {
        if (entry) { children(entry, name, []); attributes(entry, initializers[position], { 'android:name': initializers[position], 'android:value': 'androidx.startup' }); }
      });
      const actual = within('intent-filter').map(filter => {
        attributes(filter, `intent filter of ${name}`, {});
        const part = children(filter, `intent filter of ${name}`, ['action', 'category']);
        for (const child of filter.children) { attributes(child, `intent filter of ${name}`, { 'android:name': nameOf(child) }); children(child, `intent filter of ${name}`, []); }
        return { actions: part('action').map(nameOf), categories: part('category').map(nameOf) };
      });
      const text = list => JSON.stringify(list.map(filter => JSON.stringify(filter)).sort());
      if (text(actual) !== text(filters)) problems.push(`${name}: unexpected intent filters ${JSON.stringify(actual)}`);
    });
  }
  return problems;
}

/** The identity the manifest gives. Throws unless everything in it is on the list. */
export function checkManifest(manifest, channel) {
  const problems = manifestProblems(manifest, channel);
  if (problems.length > 0) throw new Error(`The merged manifest of the APK is not the expected one for a ${channel} build:\n${problems.map(problem => `  ${problem}`).join('\n')}`);
  const sdk = manifest.children.find(child => child.name === 'uses-sdk')?.attributes ?? {};
  return { applicationId: manifest.attributes.package, versionCode: manifest.attributes['android:versionCode'], versionName: manifest.attributes['android:versionName'],
    minSdk: sdk['android:minSdkVersion'], targetSdk: sdk['android:targetSdkVersion'], labels: launcherLabels(channel) };
}
