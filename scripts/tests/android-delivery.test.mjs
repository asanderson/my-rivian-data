import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';
import { APACHE_2_0, assertApk, assertNativeBuild, expectedSigner, gradleLockFiles, lockedVersion, missingNotices, parseBadging, parseSigners, property, startHere } from '../lib/android-delivery.mjs';
import { checkManifest, parseManifest, SDK } from '../lib/android-manifest.mjs';
import { lockedModules, recordedArtifacts } from '../lib/maven-notices.mjs';
import { root } from '../lib/process.mjs';
import { createSboms } from '../lib/sbom.mjs';

// The files in fixtures/android-apk are what the Android tools printed on standard output
// for development APKs of this project (2027-01-02): badging.txt, manifest-xmltree.txt and
// apksigner-36.0.0.txt with build-tools 36.0.0, apksigner-ci-runner.txt with those of the CI
// runner. They date from before the version was set, so that APK says 1.0 (code 1). Texts
// changed or written here are constructed.
const fixture = name => readFileSync(new URL(`./fixtures/android-apk/${name}`, import.meta.url), 'utf8');
const badgingText = fixture('badging.txt'), manifestText = fixture('manifest-xmltree.txt');
const digest = 'ab'.repeat(32), other = 'cd'.repeat(32);

/** Replaces text that must be there, so that no case passes because nothing changed. */
function changed(text, from, to) {
  assert.ok(text.includes(from), `fixture has no ${from}`);
  return text.replaceAll(from, to);
}
const releaseText = text => changed(changed(text, 'org.myriviandata.app.dev', 'org.myriviandata.app'), 'My Rivian Data Dev', 'My Rivian Data');

test('exactly one signing certificate is accepted, in both formats of apksigner', () => {
  const old = fixture('apksigner-36.0.0.txt'), runner = fixture('apksigner-ci-runner.txt');
  assert.equal(parseSigners(old), 'b2c972c3cfff4cbddaa706fef89c4cf86188c51db5d14ad31e565fc44b5f2c63');
  assert.equal(parseSigners(runner), 'c692a1ca33ada92782a55517e5b8338542e8d2dc91d1505d061397d8528bce4d');
  // One certificate, reported once for each signature scheme.
  assert.equal(parseSigners(runner + runner.replaceAll('V2', 'V3')), parseSigners(runner));
  assert.equal(parseSigners(runner.replaceAll('\n', '\r\n')), parseSigners(runner));
  for (const text of ['', 'DOES NOT VERIFY\n', `Signer #1 certificate SHA-1 digest: ${'cd'.repeat(20)}\n`]) assert.throws(() => parseSigners(text), /exactly one APK signing certificate, found 0/);
  for (const prefix of ['Signer #2', 'V3 Signer:', 'Source Stamp Signer']) {
    for (const text of [old, runner]) assert.throws(() => parseSigners(`${text}${prefix} certificate SHA-256 digest: ${other}\n`), /found 2/, prefix);
  }
  assert.throws(() => parseSigners(`${old}Signer #2 certificate SHA-256 digest: unknown\n`), /Unreadable certificate digest/);
});

test('the identity is read from the badging of a real APK', () => {
  assert.deepEqual(parseBadging(badgingText), {
    applicationId: 'org.myriviandata.app.dev', versionCode: 1, versionName: '1.0', compileSdk: 37, minSdk: 24, targetSdk: 37,
    label: 'My Rivian Data Dev', launchable: ['org.myriviandata.app.MainActivity'], abis: ['arm64-v8a', 'armeabi-v7a', 'x86_64'], debuggable: false, testOnly: false,
  });
  assert.throws(() => parseBadging('not an apk'), /Cannot read the APK identity/);
});

const accepted = { badging: parseBadging(badgingText), manifest: parseManifest(manifestText), channel: 'development', version: '1.0', versionCode: 1, certificate: digest };

test('packaging refuses a debuggable, foreign, mislabelled or incomplete APK', () => {
  const facts = assertApk(accepted);
  assert.deepEqual(facts.labels, { account: 'My Rivian Data Dev', sample: 'My Rivian Data Dev (Sample)' });
  assert.equal(facts.compileSdk, 37);
  const refuses = (from, to, message) => assert.throws(() => assertApk({ ...accepted, badging: parseBadging(changed(badgingText, from, to)) }), message);
  refuses("targetSdkVersion:'37'\n", "targetSdkVersion:'37'\napplication-debuggable\n", /debuggable/);
  refuses("targetSdkVersion:'37'\n", "targetSdkVersion:'37'\ntestOnly='-1'\n", /test-only/);
  refuses('org.myriviandata.app.dev', 'com.example.other', /Unexpected application ID com\.example\.other/);
  refuses("minSdkVersion:'24'", "minSdkVersion:'21'", /minimum Android API level 21/);
  refuses(" 'x86_64'", '', /Unexpected native libraries: arm64-v8a, armeabi-v7a\./);
  refuses("native-code: 'arm64-v8a' 'armeabi-v7a' 'x86_64'", "native-code: 'arm64-v8a' 'armeabi-v7a' 'x86_64'\nalt-native-code: 'x86'", /x86, x86_64/);
  refuses("application-label:'My Rivian Data Dev'", "application-label:'My Rivian Data'", /Unexpected application label/);
  refuses("targetSdkVersion:'37'", "targetSdkVersion:'36'", /differ in targetSdk/);
  assert.throws(() => assertApk({ ...accepted, version: '0.2.0', versionCode: 2000 }), /APK version 1\.0 does not match the source version 0\.2\.0/);
  assert.throws(() => assertApk({ ...accepted, versionCode: 2 }), /version code 1 is not 2/);
  assert.throws(() => assertApk({ ...accepted, certificate: undefined }), /no readable signer certificate/);
  assert.throws(() => assertApk({ ...accepted, manifest: parseManifest(changed(manifestText, 'allowBackup(0x01010280)=false', 'allowBackup(0x01010280)=true')) }), /allowBackup/);
});

test('a release candidate must carry the release ID and the expected signer', () => {
  const release = { ...accepted, channel: 'release', badging: parseBadging(releaseText(badgingText)), manifest: parseManifest(releaseText(manifestText)) };
  assert.throws(() => assertApk(release), /requires RIVIAN_ANDROID_CERT_SHA256/);
  assert.throws(() => assertApk({ ...release, expectedCertificate: `${digest} ` }), /requires RIVIAN_ANDROID_CERT_SHA256/);
  assert.throws(() => assertApk({ ...release, expectedCertificate: other }), /not the expected release certificate/);
  assert.equal(assertApk({ ...release, expectedCertificate: digest }).labels.sample, 'My Rivian Data (Sample)');
  assert.throws(() => assertApk({ ...accepted, channel: 'release', expectedCertificate: digest }), /release builds use org\.myriviandata\.app\./);
  assert.throws(() => assertApk({ ...release, channel: 'development' }), /development builds use org\.myriviandata\.app\.dev\./);
});

test('the expected signer is required for a release and refused for a development run', () => {
  assert.equal(expectedSigner('release', digest), digest);
  // As keytool prints it, and in upper case without the colons.
  const pairs = digest.toUpperCase().match(/../g).join(':');
  for (const value of [pairs, pairs.toLowerCase(), digest.toUpperCase()]) assert.equal(expectedSigner('release', value), digest);
  for (const value of [pairs.replace(':', ''), `${pairs}:`, `${digest}\n`, digest.slice(2)]) assert.throws(() => expectedSigner('release', value), /requires RIVIAN_ANDROID_CERT_SHA256/);
  for (const value of [undefined, '', 'x']) assert.throws(() => expectedSigner('release', value), /requires RIVIAN_ANDROID_CERT_SHA256/);
  for (const value of [undefined, '']) assert.equal(expectedSigner('development', value), undefined);
  assert.throws(() => expectedSigner('development', digest), /RIVIAN_ANDROID_CERT_SHA256 is set, but this is a development run\. Set RIVIAN_ANDROID_CHANNEL=release .* or unset/);
});

test('every Gradle lock file is recorded, and one that no build file uses is refused', () => {
  const directory = path.join(root, 'mobile/gen/android'), names = ['build.gradle.kts', 'app/build.gradle.kts', 'buildSrc/build.gradle.kts'];
  const scripts = Object.fromEntries(names.map(name => [name, readFileSync(path.join(directory, name), 'utf8')]));
  const locks = ['app/gradle.lockfile', 'buildSrc/buildscript-gradle.lockfile', 'buildSrc/gradle.lockfile', 'buildscript-gradle.lockfile', 'tauri-android.lockfile'];
  assert.deepEqual(gradleLockFiles([...locks].reverse(), scripts), locks);
  assert.throws(() => gradleLockFiles([...locks, 'old.lockfile'], scripts), /No Gradle build file uses these lock files: old\.lockfile/);
  assert.throws(() => gradleLockFiles([...locks, 'gradle.lockfile'], scripts), /uses these lock files: gradle\.lockfile/);
  for (const lock of locks) assert.throws(() => gradleLockFiles(locks.filter(name => name !== lock), scripts), /lock files are missing/, lock);
});

test('packaging refuses what it can see before it builds', () => {
  const script = (args, env) => {
    const result = spawnSync(process.execPath, [path.join(root, 'scripts/android-package.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, RIVIAN_ANDROID_CERT_SHA256: '', RIVIAN_ANDROID_CHANNEL: 'development', ...env } });
    assert.equal(result.status, 1);
    return result.stderr;
  };
  assert.match(script(['--skip-build'], {}), /Unknown argument: --skip-build/);
  assert.match(script([], { RIVIAN_ANDROID_CERT_SHA256: digest }), /this is a development run/);
  assert.match(script([], { RIVIAN_ANDROID_CHANNEL: 'release' }), /Release packaging requires RIVIAN_ANDROID_CERT_SHA256/);
});

test('the merged manifest of a real APK is on the list, and every change to it is refused by name', () => {
  assert.equal(checkManifest(parseManifest(manifestText), 'development').applicationId, 'org.myriviandata.app.dev');
  assert.doesNotThrow(() => checkManifest(parseManifest(releaseText(manifestText)), 'release'));
  const A = 'A: http://schemas.android.com/apk/res/android:';
  const named = (name, indent) => `${' '.repeat(indent)}${A}name(0x01010003)="${name}" (Raw: "${name}")\n`;
  const application = '      E: application (line=23)\n';
  const component = (kind, name, rest = '') => `          E: ${kind} (line=99)\n${named(name, 12)}            ${A}exported(0x01010010)=true\n${rest}`;
  const end = text => `${manifestText.trimEnd()}\n${text}`;
  const cases = {
    'an extra permission': [changed(manifestText, application, `      E: uses-permission (line=22)\n${named('android.permission.CAMERA', 8)}${application}`), /unexpected requested permission "android\.permission\.CAMERA"/],
    'a permission requested for some API levels': [changed(manifestText, application, `      E: uses-permission-sdk-23 (line=22)\n${named('android.permission.CAMERA', 8)}${application}`), /unexpected uses-permission-sdk-23 "android\.permission\.CAMERA"/],
    'an unprotected own permission': [changed(manifestText, 'protectionLevel(0x01010009)=0x00000002', 'protectionLevel(0x01010009)=0x00000000'), /protectionLevel is 0, expected 2/],
    'an extra exported activity': [end(component('activity', 'com.example.Extra')), /unexpected activity "com\.example\.Extra" \(exported\)/],
    'a second activity with a known name': [end(component('activity', 'org.myriviandata.app.MainActivity')), /unexpected activity "org\.myriviandata\.app\.MainActivity"/],
    'a service': [end(component('service', 'com.example.Sync')), /unexpected service "com\.example\.Sync"/],
    'another provider': [end(component('provider', 'com.example.Files')), /unexpected provider "com\.example\.Files"/],
    'another receiver': [end(component('receiver', 'com.example.Boot')), /unexpected receiver "com\.example\.Boot"/],
    debuggable: [changed(manifestText, application, `${application}        ${A}debuggable(0x0101000f)=true\n`), /application: unexpected android:debuggable=true/],
    'test-only': [changed(manifestText, application, `${application}        ${A}testOnly(0x01010272)=true\n`), /android:testOnly=true/],
    'a network security configuration': [changed(manifestText, application, `${application}        ${A}networkSecurityConfig(0x01010527)=@0x7f120001\n`), /android:networkSecurityConfig/],
    'cleartext allowed': [changed(manifestText, 'usesCleartextTraffic(0x010104ec)=false', 'usesCleartextTraffic(0x010104ec)=true'), /android:usesCleartextTraffic is true, expected false/],
    'cleartext unspecified': [changed(manifestText, `        ${A}usesCleartextTraffic(0x010104ec)=false\n`, ''), /android:usesCleartextTraffic is not set/],
    'backup allowed': [changed(manifestText, 'allowBackup(0x01010280)=false', 'allowBackup(0x01010280)=true'), /android:allowBackup is true, expected false/],
    'full backup content': [changed(manifestText, 'fullBackupContent(0x010104eb)=false', 'fullBackupContent(0x010104eb)=@0x7f120000'), /android:fullBackupContent is 0x7f120000, expected false/],
    'no data extraction rules': [changed(manifestText, `        ${A}dataExtractionRules(0x0101063e)=@0x7f120000\n`, ''), /android:dataExtractionRules is not set/],
    'a receiver without its permission': [changed(manifestText, `            ${A}permission(0x01010006)="android.permission.DUMP" (Raw: "android.permission.DUMP")\n`, ''), /ProfileInstallReceiver: android:permission is not set, expected "android\.permission\.DUMP"/],
    'a wrong label': [changed(manifestText, 'My Rivian Data Dev (Sample)', 'My Rivian Data (Sample)'), /SampleLauncher: android:label is "My Rivian Data \(Sample\)"/],
    'an exported restart activity': [changed(manifestText, `RestartActivity")\n            ${A}exported(0x01010010)=false`, `RestartActivity")\n            ${A}exported(0x01010010)=true`), /RestartActivity: android:exported is true, expected false/],
    'a link that opens the app': [changed(manifestText, '"android.intent.category.LAUNCHER" (Raw: "android.intent.category.LAUNCHER")', '"android.intent.category.BROWSABLE" (Raw: "android.intent.category.BROWSABLE")'), /MainActivity: unexpected intent filters/],
    'another startup initializer': [changed(manifestText, 'androidx.emoji2.text.EmojiCompatInitializer', 'com.example.Init'), /unexpected startup initializer "com\.example\.Init"/],
    'a shared user': [changed(manifestText, '    A: platformBuildVersionCode=37\n', `    A: platformBuildVersionCode=37\n    ${A}sharedUserId(0x0101000b)="x" (Raw: "x")\n`), /manifest: unexpected android:sharedUserId/],
    'the other channel': [releaseText(manifestText), /package is "org\.myriviandata\.app", expected "org\.myriviandata\.app\.dev"/],
  };
  for (const [what, [text, message]] of Object.entries(cases)) assert.throws(() => checkManifest(parseManifest(text), 'development'), message, what);
  for (const name of ['RestartActivity', 'InitializationProvider']) {
    assert.throws(() => checkManifest(parseManifest(changed(manifestText, name, 'Gone')), 'development'), new RegExp(`missing (activity|provider) \\S+${name}`));
  }
});

test('values, IDs and elements that only look right are refused', () => {
  // All of these are constructed from the real dump.
  const A = 'A: http://schemas.android.com/apk/res/android:';
  const sdk = `      E: uses-sdk (line=7)\n        ${A}minSdkVersion(0x0101020c)=24\n        ${A}targetSdkVersion(0x01010270)=37\n`;
  const theme = `        ${A}theme(0x01010000)=@0x7f100274\n`;
  const cases = {
    // Android goes by the ID, and this one is that of debuggable.
    'an allowed name with another ID': [changed(manifestText, theme, `        ${A}theme(0x0101000f)=true\n`), /application: android:theme has the ID 0x0101000f, expected the ID 0x01010000/],
    'an allowed name without an ID': [changed(manifestText, theme, `        ${A}theme=@0x7f100274\n`), /application: android:theme has no ID/],
    'a plain attribute with an ID': [changed(manifestText, 'A: platformBuildVersionCode=37', 'A: platformBuildVersionCode(0x0101000f)=37'), /platformBuildVersionCode has the ID 0x0101000f, expected no ID/],
    'another component factory': [changed(manifestText, 'androidx.core.app.CoreComponentFactory', 'com.example.Factory'), /android:appComponentFactory is "com\.example\.Factory"/],
    'extracted native libraries': [changed(manifestText, 'extractNativeLibs(0x010104ea)=false', 'extractNativeLibs(0x010104ea)=true'), /android:extractNativeLibs is true, expected false/],
    'a second uses-sdk': [changed(manifestText, sdk, sdk + sdk), /2 uses-sdk elements, expected 1/],
    'no uses-sdk': [changed(manifestText, sdk, ''), /0 uses-sdk elements, expected 1/],
    'another minimum': [changed(manifestText, 'minSdkVersion(0x0101020c)=24', 'minSdkVersion(0x0101020c)=21'), /android:minSdkVersion is 21, expected 24/],
    'another target': [changed(manifestText, 'targetSdkVersion(0x01010270)=37', 'targetSdkVersion(0x01010270)=28'), /android:targetSdkVersion is 28, expected 37/],
  };
  for (const [what, [text, message]] of Object.entries(cases)) assert.throws(() => checkManifest(parseManifest(text), 'development'), message, what);
  const gradle = readFileSync(path.join(root, 'mobile/gen/android/app/build.gradle.kts'), 'utf8');
  assert.deepEqual({ min: Number(gradle.match(/\bminSdk = (\d+)/)[1]), target: Number(gradle.match(/\btargetSdk = (\d+)/)[1]) }, SDK);
});

test('a signer whose digest line cannot be read is not ignored', () => {
  // Constructed: no known apksigner words a digest like this.
  for (const [text, signer] of [[fixture('apksigner-36.0.0.txt'), 'Signer #2'], [fixture('apksigner-ci-runner.txt'), 'V3 Signer:']]) {
    assert.throws(() => parseSigners(`${text}${signer} certificate DN: CN=other\n${signer} certificate digest (SHA-256): ${other}\n`), /names a signer without a certificate digest/);
  }
});

test('a manifest dump that cannot be read is refused', () => {
  assert.throws(() => parseManifest(''), /Cannot read the APK manifest/);
  assert.throws(() => parseManifest(`${manifestText}          T: 'text'\n`), /Unreadable line/);
  assert.throws(() => parseManifest(`${manifestText}error: truncated\n`), /Unreadable line/);
  assert.throws(() => parseManifest(changed(manifestText, '    A: platformBuildVersionCode=37\n', '    A: platformBuildVersionCode=37\n    A: platformBuildVersionCode=38\n')), /twice/);
});

/** A zip archive of stored files. */
function zip(entries) {
  const locals = [], directory = [];
  let offset = 0;
  for (const [name, body] of entries) {
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); common.writeUInt32LE(crc32(body), 10); common.writeUInt32LE(body.length, 14); common.writeUInt32LE(body.length, 18); common.writeUInt16LE(name.length, 22);
    const end = Buffer.alloc(14);
    end.writeUInt32LE(offset, 10);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, Buffer.from(name), body]);
    directory.push(Buffer.from('PK\x01\x02\x14\0'), common, end, Buffer.from(name));
    locals.push(local); offset += local.length;
  }
  const central = Buffer.concat(directory), end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
}

test('an APK from another revision, uncommitted source or another NDK is refused', () => {
  const revision = 'f0'.repeat(20), ndk = '30.0.16248370';
  const library = (stamp, build = '16248370') => Buffer.from(`\x7fELF text ${stamp}GPL-3.0-only\0Android\0r30${'\0'.repeat(61)}${build}${'\0'.repeat(56)}`, 'latin1');
  const apk = (body = library(revision), abis = ['x86_64', 'arm64-v8a', 'armeabi-v7a']) => zip([['classes.dex', Buffer.from('dex')],
    ...abis.map((abi, index) => [`lib/${abi}/librivian_mobile.so`, index ? library(revision) : body])]);
  assert.doesNotThrow(() => assertNativeBuild({ apk: apk(), revision, ndk }));
  for (const stamp of ['0f'.repeat(20), `${revision}-dirty`, 'unknown']) {
    assert.throws(() => assertNativeBuild({ apk: apk(library(stamp)), revision, ndk }), /lib\/x86_64\/librivian_mobile\.so was not built from the clean source/, stamp);
  }
  assert.throws(() => assertNativeBuild({ apk: apk(library(revision, '15000000')), revision, ndk }), /NDK build 15000000, but NDK_HOME is 30\.0\.16248370/);
  assert.throws(() => assertNativeBuild({ apk: apk(undefined, ['arm64-v8a', 'armeabi-v7a']), revision, ndk }), /Unexpected native libraries in the APK/);
  assert.throws(() => assertNativeBuild({ apk: apk(undefined, ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86']), revision, ndk }), /Unexpected native libraries in the APK/);
});

test('tool versions are read from the files that hold them', () => {
  assert.equal(property('Pkg.Desc = Android NDK\nPkg.Revision = 30.0.1\n', 'Pkg.Revision', 'x'), '30.0.1');
  assert.equal(property('IMPLEMENTOR="Ubuntu"\nJAVA_VERSION="21.0.13"\n', 'JAVA_VERSION', 'x'), '21.0.13');
  assert.throws(() => property('JAVA_VERSION_DATE="2026"\n', 'JAVA_VERSION', 'release'), /release has no JAVA_VERSION/);
  const lock = readFileSync(path.join(root, 'mobile/gen/android/buildscript-gradle.lockfile'), 'utf8');
  for (const module of ['com.android.tools.build:gradle', 'org.jetbrains.kotlin:kotlin-gradle-plugin']) assert.match(lockedVersion(lock, module), /^\d+\.\d+\.\d+$/);
  assert.throws(() => lockedVersion(lock, 'com.example:none'), /found 0/);
});

test('notices may link only to files that the source archive holds', () => {
  const index = '| a | 1 | MIT | [files](dependency-licenses/a-1/) |\n| b | 1 | MIT | [text](dependency-licenses/b-1/LICENSE) |\n';
  assert.deepEqual(missingNotices(index, ['docs/dependency-licenses/a-1/LICENSE', 'docs/dependency-licenses/b-1/LICENSE']), []);
  assert.deepEqual(missingNotices(index, ['docs/dependency-licenses/a-10/LICENSE', 'docs/dependency-licenses/b-1/NOTICE']), ['dependency-licenses/a-1/', 'dependency-licenses/b-1/LICENSE']);
  assert.throws(() => missingNotices('', []), /links to no notice files/);
  // The text that libraries without one of their own rely on is retained with jackson-annotations.
  // Git may check it out with Windows line endings.
  const text = readFileSync(path.join(root, 'docs/dependency-licenses/maven-com.fasterxml.jackson.core-jackson-annotations-2.15.3/META-INF/LICENSE'), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(createHash('sha256').update(text).digest('hex'), APACHE_2_0);
});

test('the bundle note names the launcher entries of its channel and never calls a development build published', () => {
  const facts = { version: '0.2.0', revision: 'f'.repeat(40), apk: 'a.apk', certificate: digest, apacheText: 'docs/dependency-licenses/x/LICENSE' };
  const development = startHere({ ...facts, channel: 'development' }), release = startHere({ ...facts, channel: 'release' });
  assert.match(development, /throwaway key; no publisher identity/);
  assert.match(development, /Uninstall an earlier development build/);
  assert.match(development, /Open My Rivian Data Dev and sign in, or open My Rivian Data Dev \(Sample\) for/);
  assert.ok(development.includes(digest) && development.includes('my-rivian-data-source/docs/dependency-licenses/x/LICENSE'));
  assert.doesNotMatch(development, /Release candidate/);
  assert.match(release, /separate trusted channel/);
  assert.match(release, /Open My Rivian Data and sign in, or open My Rivian Data \(Sample\) for/);
  assert.doesNotMatch(release, /throwaway| Dev\b/);
  for (const text of [development, release]) {
    assert.match(text, /Unofficial and unaffiliated with Rivian\. Real-account compatibility is unverified/);
    assert.doesNotMatch(text, /tested|emulator/i);
    // Android 7 has one switch for all apps; the permission for one app came with Android 8.
    assert.match(text, /Android 8\.0 or newer: allow that one app .* turn the permission off again/);
    assert.match(text, /Android 7: one switch, Unknown sources .* turn it off again/);
    assert.match(text, /not verified, that is Google's developer\nverification: this developer is not registered with Google\. docs\/ANDROID-OWNER-GUIDE\.md/);
    // A WebView can be too old to run the code that asks for a newer one.
    assert.match(text, /WebView \(or Chrome\) 116 or newer\. If it asks for a newer WebView,\nsays that it has not started or stays blank, update/);
  }
});

const sbomInput = { version: '1.0.0', revision: 'a'.repeat(40), cargoLock: '', npmLock: { packages: {} } };

test('the SBOMs list the libraries on the runtime classpath with the checksums Gradle verifies', () => {
  const read = file => readFileSync(path.join(root, file), 'utf8');
  const gradle = { lockText: read('mobile/gen/android/app/gradle.lockfile'), verificationText: read('mobile/gen/android/gradle/verification-metadata.xml'),
    artifactsOf: recordedArtifacts(path.join(root, 'docs/dependency-licenses')) };
  const input = { ...sbomInput, notices: read('docs/ANDROID-THIRD-PARTY-NOTICES.md'), gradle };
  const { cyclonedx, spdx } = createSboms(input);
  assert.equal(cyclonedx.components.length, lockedModules(gradle.lockText).length);
  const webkit = cyclonedx.components.find(component => component.name === 'webkit');
  assert.equal(webkit.purl, `pkg:maven/androidx.webkit/webkit@${webkit.version}?type=aar`);
  assert.match(webkit.hashes[0].content, /^[0-9a-f]{64}$/);
  assert.match(webkit.licenses[0].license.name, /Apache/);
  // The index adds prose to the license of a module whose parent POM declares it.
  const future = cyclonedx.components.find(component => component.name === 'listenablefuture');
  assert.equal(future.purl, `pkg:maven/com.google.guava/listenablefuture@${future.version}`);
  assert.equal(future.licenses[0].license.name, 'The Apache Software License, Version 2.0');
  assert.match(future.properties.find(property => property.name === 'my-rivian-data:license-declared-by').value, /^com\.google\.guava:guava-parent:/);
  for (const component of cyclonedx.components) assert.doesNotMatch(component.licenses?.[0].license.name ?? '', /POM|Not declared/, component.purl);
  const bom = cyclonedx.components.find(component => component.name === 'kotlin-bom');
  assert.equal(bom.hashes, undefined);
  // Some artifacts are not named for their module.
  assert.ok(cyclonedx.components.find(component => component.name === 'lifecycle-runtime-android').hashes);
  const entry = spdx.packages.find(item => item.name === 'androidx.webkit:webkit');
  assert.equal(entry.downloadLocation, 'NOASSERTION');
  assert.equal(entry.checksums[0].checksumValue, webkit.hashes[0].content);
  assert.equal(new Set(cyclonedx.components.map(component => component['bom-ref'])).size, cyclonedx.components.length);
  assert.throws(() => createSboms({ ...input, gradle: { ...gradle, verificationText: '' } }), /no checksum for activity-\S+\.aar of androidx\.activity:activity /);
  assert.throws(() => createSboms({ ...input, notices: '' }), /no row for androidx\.activity:activity /);
});

test('without Gradle libraries the SBOMs are what they were', () => {
  const { spdx } = createSboms({ ...sbomInput, notices: '' });
  assert.doesNotMatch(JSON.stringify(spdx), /Gradle|maven/);
});
