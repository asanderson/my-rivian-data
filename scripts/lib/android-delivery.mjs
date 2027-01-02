// Facts read back from the built APK, and the note that goes with it. Packaging fails
// closed when the package is not the expected app, is debuggable, was built from
// another source or is not signed by exactly one key.
import { applicationIdOf, checkManifest, launcherLabels, SDK } from './android-manifest.mjs';
import { zipFiles } from './zip.mjs';

export const ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86_64'];
const SHA256 = /^[0-9a-f]{64}$/;

/**
 * Output of: apksigner verify --print-certs FILE.apk. Build-tools 36.0.0 print one
 * line per signer ("Signer #1 certificate ..."), newer ones one per signature scheme
 * ("V2 Signer: certificate ..."). Every line with a digest must name the same certificate.
 */
export function parseSigners(output) {
  const digests = [...output.matchAll(/certificate SHA-256 digest:[ \t]*(.*?)[ \t]*$/gm)].map(match => match[1]);
  const unread = digests.find(digest => !SHA256.test(digest));
  if (unread !== undefined) throw new Error(`Unreadable certificate digest from apksigner: ${unread.slice(0, 100)}`);
  const certificates = new Set(digests);
  if (certificates.size !== 1) throw new Error(`Expected exactly one APK signing certificate, found ${certificates.size}.`);
  // Each signer is named with its certificate's DN. One without a digest line read above is not ignored.
  const signers = line => [...output.matchAll(line)].map(match => match[1]).sort().join('\n');
  if (signers(/^(.*)certificate DN:/gm) !== signers(/^(.*)certificate SHA-256 digest:/gm)) {
    throw new Error('apksigner names a signer without a certificate digest, or a digest without its signer.');
  }
  return digests[0];
}

/** Output of: aapt2 dump badging FILE.apk */
export function parseBadging(output) {
  const identity = output.match(/^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'.*? compileSdkVersion='(\d+)'/m);
  const minSdk = output.match(/^(?:sdkVersion|minSdkVersion):'(\d+)'/m)?.[1];
  const targetSdk = output.match(/^targetSdkVersion:'(\d+)'/m)?.[1];
  const label = output.match(/^application-label:'(.*)'$/m)?.[1];
  if (!identity || !minSdk || !targetSdk || label === undefined) throw new Error('Cannot read the APK identity.');
  const abis = [...output.matchAll(/^(?:alt-)?native-code: (.+)$/gm)].flatMap(line => [...line[1].matchAll(/'([^']+)'/g)].map(match => match[1])).sort();
  return { applicationId: identity[1], versionCode: Number(identity[2]), versionName: identity[3], compileSdk: Number(identity[4]),
    minSdk: Number(minSdk), targetSdk: Number(targetSdk), label, launchable: [...output.matchAll(/^launchable-activity: name='([^']+)'/gm)].map(match => match[1]),
    abis, debuggable: /^application-debuggable\b/m.test(output), testOnly: /^testOnly=/m.test(output) };
}

/** `manifest` is what parseManifest returns. Returns the facts that BUILD.json records. */
export function assertApk({ badging, manifest, channel, version, versionCode, certificate, expectedCertificate }) {
  const expectedId = applicationIdOf(channel);
  if (badging.applicationId !== expectedId) throw new Error(`Unexpected application ID ${badging.applicationId}; ${channel} builds use ${expectedId}.`);
  if (badging.debuggable) throw new Error('The APK is debuggable. Only non-debuggable builds are packaged.');
  if (badging.testOnly) throw new Error('The APK is marked test-only.');
  if (badging.versionName !== version) throw new Error(`APK version ${badging.versionName} does not match the source version ${version}.`);
  if (badging.versionCode !== versionCode) throw new Error(`APK version code ${badging.versionCode} is not ${versionCode}, the code of version ${version}.`);
  if (badging.minSdk !== SDK.min) throw new Error(`Unexpected minimum Android API level ${badging.minSdk}.`);
  if (badging.abis.join(',') !== ABIS.join(',')) throw new Error(`Unexpected native libraries: ${badging.abis.join(', ') || 'none'}.`);
  const labels = launcherLabels(channel);
  if (badging.label !== labels.account) throw new Error(`Unexpected application label ${badging.label}; ${channel} builds use ${labels.account}.`);
  const facts = checkManifest(manifest, channel);
  for (const key of ['applicationId', 'versionCode', 'versionName', 'minSdk', 'targetSdk']) {
    if (facts[key] !== badging[key]) throw new Error(`The APK manifest and its badging differ in ${key}: ${facts[key]} and ${badging[key]}.`);
  }
  if (!SHA256.test(certificate ?? '')) throw new Error('The APK has no readable signer certificate.');
  if (channel === 'release') {
    if (certificate !== expectedSigner(channel, expectedCertificate)) throw new Error('The APK signer is not the expected release certificate.');
  }
  return { ...facts, compileSdk: badging.compileSdk, abis: badging.abis };
}

/** A SHA-256 certificate digest as apksigner prints it. Takes either case and keytool's colon-separated pairs; undefined for anything else. */
export function certificateDigest(value = '') {
  const digest = (/^[0-9a-f]{2}(?::[0-9a-f]{2}){31}$/i.test(value) ? value.replaceAll(':', '') : value).toLowerCase();
  return SHA256.test(digest) ? digest : undefined;
}

/**
 * The digest a release candidate's signer must have. A development build has a throwaway
 * key, so a digest given for one means that the channel was forgotten.
 */
export function expectedSigner(channel, value) {
  if (channel === 'development') {
    if (value) throw new Error('RIVIAN_ANDROID_CERT_SHA256 is set, but this is a development run. Set RIVIAN_ANDROID_CHANNEL=release for a release candidate, or unset RIVIAN_ANDROID_CERT_SHA256.');
    return undefined;
  }
  const digest = certificateDigest(value);
  if (!digest) throw new Error('Release packaging requires RIVIAN_ANDROID_CERT_SHA256, the expected signer certificate digest (64 hexadecimal digits, or 32 pairs separated by colons as keytool prints them).');
  return digest;
}

/**
 * The native libraries say which revision the build stamped and which NDK linked them.
 * This covers the libraries only; that the rest of the APK is from the same source
 * follows from packaging building it.
 */
export function assertNativeBuild({ apk, revision, ndk }) {
  const expected = ABIS.map(abi => `lib/${abi}/librivian_mobile.so`);
  const libraries = [...zipFiles(apk, name => name.endsWith('.so'))];
  const names = libraries.map(library => library.name).sort();
  if (names.join() !== expected.join()) throw new Error(`Unexpected native libraries in the APK: ${names.join(', ') || 'none'}.`);
  for (const { name, body } of libraries) {
    if (body.includes(`${revision}-dirty`) || !body.includes(revision)) {
      throw new Error(`${name} was not built from the clean source of ${revision}.`);
    }
    // The NDK's note section: the release name and the build number, each padded with zero bytes.
    const build = body.toString('latin1').match(/r\d\d[a-z]?\0+(\d{7,9})\0/)?.[1];
    if (!build || build !== ndk.split('.')[2]) throw new Error(`${name} was linked with NDK build ${build ?? '(none found)'}, but NDK_HOME is ${ndk}.`);
  }
}

/** One value of a `KEY=value` or `Key = value` file, without the quotes around it. */
export function property(text, key, file) {
  const line = text.split(/\r?\n/).find(row => row.split('=')[0].trim() === key);
  const value = line?.slice(line.indexOf('=') + 1).trim().replace(/^"(.*)"$/, '$1');
  if (!value) throw new Error(`${file} has no ${key}.`);
  return value;
}

/** The version a Gradle lock file holds for one module. */
export function lockedVersion(lockText, module) {
  const versions = lockText.split(/\r?\n/).filter(line => line.startsWith(`${module}:`)).map(line => line.slice(module.length + 1).split('=')[0]);
  if (versions.length !== 1) throw new Error(`Expected one locked version of ${module}, found ${versions.length}.`);
  return versions[0];
}

/**
 * The Gradle lock files, as paths below the Android project. `buildFiles` maps the path of
 * each build script to its text. Fails unless the lock files found are exactly those that
 * the scripts use, so that none is left out of a record or left over.
 */
export function gradleLockFiles(found, buildFiles) {
  const used = new Set();
  for (const [file, script] of Object.entries(buildFiles)) {
    const text = script.replaceAll('\r\n', '\n');
    const directory = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
    if (/^buildscript \{$[^]*?^ {4}dependencyLocking \{$[^]*?^\}$/m.test(text)) used.add(`${directory}buildscript-gradle.lockfile`);
    if (/^dependencyLocking \{$/m.test(text)) used.add(`${directory}gradle.lockfile`);
    for (const [, name] of text.matchAll(/^\s*lockFile = rootProject\.file\("([^"]+)"\)$/gm)) used.add(name);
  }
  const unused = found.filter(file => !used.has(file)), missing = [...used].filter(file => !found.includes(file));
  if (unused.length > 0) throw new Error(`No Gradle build file uses these lock files: ${unused.join(', ')}.`);
  if (missing.length > 0) throw new Error(`Gradle lock files are missing: ${missing.join(', ')}.`);
  return [...found].sort();
}

/** SHA-256 of the Apache License 2.0 text as the Apache Software Foundation publishes it. */
export const APACHE_2_0 = 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30';

/** What a notices index links to and the source archive lacks. `archived` lists its files below the prefix. */
export function missingNotices(index, archived) {
  const files = new Set(archived);
  const links = [...new Set([...index.matchAll(/\]\((dependency-licenses\/[^)]+)\)/g)].map(match => match[1]))];
  if (links.length === 0) throw new Error('The notices index links to no notice files.');
  return links.filter(link => (link.endsWith('/') ? !archived.some(file => file.startsWith(`docs/${link}`)) : !files.has(`docs/${link}`)));
}

export function startHere({ version, revision, channel, apk, certificate, apacheText }) {
  const labels = launcherLabels(channel);
  return [
    'My Rivian Data for Android — Your vehicles. Your data.', '',
    `${channel === 'release' ? 'Release candidate' : 'Development build (signed with a throwaway key; no publisher identity)'}: version ${version}`,
    `Source revision: ${revision}`,
    `Signer certificate SHA-256: ${certificate}`, '',
    `1. Check ${apk} against SHA256SUMS before installing.`,
    '2. Copy the APK to an Android 7.0 or newer device and open it in the Files app.',
    '3. Android 8.0 or newer: allow that one app to install unknown apps, choose Install, then turn the permission off again.',
    '   Android 7: one switch, Unknown sources in the security settings, covers every app. Turn it on, install, then turn it off again.',
    `4. Open ${labels.account} and sign in, or open ${labels.sample} for fictional vehicles.`, '',
    'If Android refuses the app because its developer is not verified, that is Google\'s developer',
    'verification: this developer is not registered with Google. docs/ANDROID-OWNER-GUIDE.md in the',
    'source archive says what you can do.', '',
    'The app needs Android System WebView (or Chrome) 116 or newer. If it asks for a newer WebView,',
    'says that it has not started or stays blank, update both from your app store.',
    'Passwords are never saved. Remember sign-in is optional and uses Android Keystore.',
    channel === 'release'
      ? 'Install only when the signer certificate matches the fingerprint published by the maintainer through a separate trusted channel.'
      : 'Development builds seldom share a key. Uninstall an earlier development build before installing this one.',
    'Unofficial and unaffiliated with Rivian. Real-account compatibility is unverified; see docs/STATUS.md in the source archive.', '',
    'GPL-3.0-only; the license is in LICENSE. The corresponding source is in source.tar.gz.',
    'Third-party notices are in ANDROID-THIRD-PARTY-NOTICES.md and THIRD-PARTY-NOTICES.md. The license',
    'texts they link to are in source.tar.gz, in my-rivian-data-source/docs/dependency-licenses/.',
    'Some libraries under the Apache License 2.0 ship no text of their own. A copy of that license is',
    `my-rivian-data-source/${apacheText}`, '',
  ].join('\n');
}
