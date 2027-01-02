# Android App Phase D: Delivery

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the built APK into a checked, sideloadable bundle with an emulator smoke test, and add a fail-closed signed release-candidate workflow that publishes nothing.

**Architecture:** Packaging reads the APK back with `apksigner` and `aapt2` and refuses anything unexpected. The bundle carries checksums, build facts, SBOMs, notices, the license and the corresponding source. Development builds use a throwaway key and a separate application ID; release candidates require the maintainer keystore, the expected signer certificate and a signed checksum manifest.

**Tech Stack:** Rust 1.101.0 (edition 2024), Tokio, Tauri 2.13, React 19 with TypeScript, Kotlin with the Android Gradle plugin, Node 24 build scripts, GitHub Actions.

**Spec:** [`docs/superpowers/specs/2027-01-01-android-app-design.md`](../../specs/2027-01-01-android-app-design.md) · **Index:** [`2027-01-01-android-app.md`](../2027-01-01-android-app.md)

> **Before Task 9:** read [Carried forward from the Phase C reviews](../2027-01-01-android-app.md#carried-forward-from-the-phase-c-reviews) in the index, and the open rows of the two tables above it. The app has never been started, so Task 9 begins with the emulator launch. Phase C also changed things this file's code assumes: the signing key file carries a `channel=` line, the runner's `apksigner` prints `V2 Signer:` lines, and CI builds are development builds with `Dev` labels. Only the release workflow's `keystore.properties` line below has been corrected; the other code blocks are as first written.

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


Requires Phase C (a building APK).

**Verified on 2027-01-01** in the scratch copy: the packaging helper tests and the
manifest-signing test (with a throwaway GPG key) pass, and every script passes a
syntax check. **Not verified there:** the packaging and smoke scripts end to end
and both workflows, which need the Android SDK, an emulator and CI.

## File structure

| File | Responsibility |
| --- | --- |
| `scripts/lib/android-delivery.mjs` | Parse signer and package facts; refuse an unexpected APK; bundle note text |
| `scripts/android-package.mjs` | Build the `dist/android/` bundle from a clean revision |
| `scripts/android-smoke.mjs` | Install the packaged APK on an emulator or device and check observable behavior |
| `scripts/lib/gpg.mjs` | Detached signature over a checksum manifest, shared by desktop and Android |
| `scripts/sign-android-manifest.mjs` | Sign the checksum manifest of a verified release-channel bundle |
| `.github/workflows/android.yml` | Adds packaging, smoke test and artifact upload |
| `.github/workflows/android-release.yml` | Manual, fail-closed signed candidate |

### Task 9: Delivery bundle and emulator smoke test

**Files:**
- Create: `scripts/lib/android-delivery.mjs`, `scripts/tests/android-delivery.test.mjs`, `scripts/android-package.mjs`, `scripts/android-smoke.mjs`
- Modify: `.github/workflows/android.yml`, `.github/dependabot.yml`

**Interfaces:**
- Consumes: `sha256` from `scripts/lib/delivery.mjs`; `createSboms` from `scripts/lib/sbom.mjs`; the signed APK from Phase C Task 7; `docs/ANDROID-THIRD-PARTY-NOTICES.md` from Task 5.
- Produces:
  - `channelOf(value) -> 'development' | 'release'`, `parseSigners(text) -> string` (one certificate SHA-256 digest), `parseBadging(text) -> { applicationId, versionCode, versionName, minSdk, targetSdk, abis, debuggable }`, `assertApk({ badging, channel, version, certificate, expectedCertificate })`, `startHere({ version, revision, channel, apk, certificate }) -> string`
  - `dist/android/`: `my-rivian-data-VERSION-android-CHANNEL.apk`, `BUILD.json` (`version`, `revision`, `platform: "android"`, `channel`, `apk`, `sha256`, `application`, `signing.certificate_sha256`, `source`, `locks`, `tools`, `ci`), `SBOM.cyclonedx.json`, `SBOM.spdx.json`, `LICENSE`, `ANDROID-THIRD-PARTY-NOTICES.md`, `THIRD-PARTY-NOTICES.md`, `source.tar.gz`, `START-HERE.txt`, `SHA256SUMS`
  - Environment: `RIVIAN_ANDROID_CHANNEL`, and for release `RIVIAN_ANDROID_CERT_SHA256`

- [ ] **Step 1: Write the failing packaging tests**

<details>
<summary><code>scripts/tests/android-delivery.test.mjs</code> (52 lines)</summary>

```js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertApk, channelOf, parseBadging, parseSigners, startHere } from '../lib/android-delivery.mjs';

const digest = 'ab'.repeat(32);
const badgingText = [
  "package: name='org.myriviandata.app.dev' versionCode='2000' versionName='0.2.0' platformBuildVersionName='17' compileSdkVersion='37'",
  "sdkVersion:'24'", "targetSdkVersion:'37'", "uses-permission: name='android.permission.INTERNET'",
  "application-label:'My Rivian Data Dev'", "native-code: 'arm64-v8a' 'armeabi-v7a' 'x86_64'", '',
].join('\n');

test('exactly one APK signer is accepted and its certificate digest is recorded', () => {
  assert.equal(parseSigners(`Signer #1 certificate DN: CN=x\nSigner #1 certificate SHA-256 digest: ${digest}\nSigner #1 certificate SHA-1 digest: ${'cd'.repeat(20)}\n`), digest);
  assert.throws(() => parseSigners('DOES NOT VERIFY\n'), /exactly one APK signer, found 0/);
  assert.throws(() => parseSigners(`Signer #1 certificate SHA-256 digest: ${digest}\nSigner #2 certificate SHA-256 digest: ${digest}\n`), /found 2/);
});

test('packaging refuses a debuggable, foreign, mislabelled or incomplete APK', () => {
  const badging = parseBadging(badgingText);
  assert.deepEqual(badging, { applicationId: 'org.myriviandata.app.dev', versionCode: 2000, versionName: '0.2.0', minSdk: 24, targetSdk: 37, abis: ['arm64-v8a', 'armeabi-v7a', 'x86_64'], debuggable: false });
  const accepted = { badging, channel: 'development', version: '0.2.0', certificate: digest };
  assert.doesNotThrow(() => assertApk(accepted));
  assert.throws(() => assertApk({ ...accepted, badging: parseBadging(badgingText + 'application-debuggable\n') }), /debuggable/);
  assert.throws(() => assertApk({ ...accepted, badging: { ...badging, applicationId: 'com.example.other' } }), /Unexpected application ID/);
  assert.throws(() => assertApk({ ...accepted, version: '0.3.0' }), /does not match the source version/);
  assert.throws(() => assertApk({ ...accepted, badging: { ...badging, abis: ['arm64-v8a'] } }), /Unexpected native libraries/);
  assert.throws(() => assertApk({ ...accepted, badging: { ...badging, minSdk: 21 } }), /minimum Android API level/);
  assert.throws(() => parseBadging('not an apk'), /Cannot read the APK identity/);
});

test('a release candidate must carry the release ID and the expected signer', () => {
  const badging = { ...parseBadging(badgingText), applicationId: 'org.myriviandata.app' };
  const release = { badging, channel: 'release', version: '0.2.0', certificate: digest };
  assert.throws(() => assertApk(release), /requires RIVIAN_ANDROID_CERT_SHA256/);
  assert.throws(() => assertApk({ ...release, expectedCertificate: 'ef'.repeat(32) }), /not the expected release certificate/);
  assert.doesNotThrow(() => assertApk({ ...release, expectedCertificate: digest }));
  assert.throws(() => assertApk({ ...release, expectedCertificate: digest, badging: parseBadging(badgingText) }), /release builds use org\.myriviandata\.app\./);
  assert.equal(channelOf(undefined), 'development');
  assert.throws(() => channelOf('beta'), /development or release/);
});

test('the bundle note states the signer and never calls a development build published', () => {
  const development = startHere({ version: '0.2.0', revision: 'f'.repeat(40), channel: 'development', apk: 'a.apk', certificate: digest });
  assert.match(development, /throwaway key; no publisher identity/);
  assert.match(development, /Uninstall an earlier development build/);
  assert.match(development, new RegExp(digest));
  assert.doesNotMatch(development, /Release candidate/);
  assert.match(startHere({ version: '0.2.0', revision: 'f'.repeat(40), channel: 'release', apk: 'a.apk', certificate: digest }), /separate trusted channel/);
});

const lock = (entries) => entries.map(([name, version, dependencies = []]) =>
  `[[package]]\nname = "${name}"\nversion = "${version}"\n${name.startsWith('rivian-') ? '' : 'source = "registry+https://github.com/rust-lang/crates.io-index"\n'}${dependencies.length ? `dependencies = [\n${dependencies.map(dependency => ` "${dependency}",\n`).join('')}]\n` : ''}`).join('\n');
```

</details>

Run: `node --test scripts/tests/android-delivery.test.mjs`
Expected: FAIL with `Cannot find module` for `../lib/android-delivery.mjs`.

- [ ] **Step 2: Implement the checks**

<details>
<summary><code>scripts/lib/android-delivery.mjs</code> (61 lines)</summary>

```js
// Facts read back from the built APK. Packaging fails closed when the package
// is not the expected app, is debuggable, or is not signed by exactly one key.

export const APPLICATION_ID = 'org.myriviandata.app';
export const ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86_64'];

export function channelOf(value = 'development') {
  if (value !== 'development' && value !== 'release') throw new Error('RIVIAN_ANDROID_CHANNEL must be development or release.');
  return value;
}

/** Output of: apksigner verify --print-certs FILE.apk */
export function parseSigners(output) {
  const digests = [...output.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([0-9a-f]{64})$/gm)].map(match => match[1]);
  if (digests.length !== 1) throw new Error(`Expected exactly one APK signer, found ${digests.length}.`);
  return digests[0];
}

/** Output of: aapt2 dump badging FILE.apk */
export function parseBadging(output) {
  const identity = output.match(/^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m);
  const minSdk = output.match(/^(?:sdkVersion|minSdkVersion):'(\d+)'/m)?.[1];
  const targetSdk = output.match(/^targetSdkVersion:'(\d+)'/m)?.[1];
  const abis = [...(output.match(/^native-code: (.+)$/m)?.[1] ?? '').matchAll(/'([^']+)'/g)].map(match => match[1]).sort();
  if (!identity || !minSdk || !targetSdk) throw new Error('Cannot read the APK identity.');
  return { applicationId: identity[1], versionCode: Number(identity[2]), versionName: identity[3],
    minSdk: Number(minSdk), targetSdk: Number(targetSdk), abis, debuggable: /^application-debuggable$/m.test(output) };
}

export function assertApk({ badging, channel, version, certificate, expectedCertificate }) {
  const expectedId = channel === 'release' ? APPLICATION_ID : `${APPLICATION_ID}.dev`;
  if (badging.applicationId !== expectedId) throw new Error(`Unexpected application ID ${badging.applicationId}; ${channel} builds use ${expectedId}.`);
  if (badging.debuggable) throw new Error('The APK is debuggable. Only non-debuggable builds are packaged.');
  if (badging.versionName !== version) throw new Error(`APK version ${badging.versionName} does not match the source version ${version}.`);
  if (badging.minSdk !== 24) throw new Error(`Unexpected minimum Android API level ${badging.minSdk}.`);
  if (badging.abis.join(',') !== [...ABIS].sort().join(',')) throw new Error(`Unexpected native libraries: ${badging.abis.join(', ') || 'none'}.`);
  if (channel === 'release') {
    if (!/^[0-9a-f]{64}$/.test(expectedCertificate ?? '')) throw new Error('Release packaging requires RIVIAN_ANDROID_CERT_SHA256, the expected signer certificate digest.');
    if (certificate !== expectedCertificate) throw new Error('The APK signer is not the expected release certificate.');
  }
}

export function startHere({ version, revision, channel, apk, certificate }) {
  return [
    'My Rivian Data for Android — Your vehicles. Your data.', '',
    `${channel === 'release' ? 'Release candidate' : 'Development build (signed with a throwaway key; no publisher identity)'}: version ${version}`,
    `Source revision: ${revision}`,
    `Signer certificate SHA-256: ${certificate}`, '',
    `1. Check ${apk} against SHA256SUMS before installing.`,
    '2. Copy the APK to an Android 7.0 or newer device and open it in the Files app.',
    '3. Allow that one app to install unknown apps, choose Install, then turn the permission off again.',
    '4. Open My Rivian Data and sign in, or open My Rivian Data (Sample) for fictional vehicles.', '',
    'Passwords are never saved. Remember sign-in is optional and uses Android Keystore.',
    channel === 'release'
      ? 'Install only when the signer certificate matches the fingerprint published by the maintainer through a separate trusted channel.'
      : 'Each development build has a new key. Uninstall an earlier development build before installing this one.',
    'Unofficial and unaffiliated with Rivian. Real-account compatibility is unverified; see docs/STATUS.md in the source archive.',
    'GPL-3.0-only. Third-party notices are in ANDROID-THIRD-PARTY-NOTICES.md and THIRD-PARTY-NOTICES.md;',
    'license texts and the corresponding source are in source.tar.gz.', '',
  ].join('\n');
}
```

</details>

Run: `node --test scripts/tests/android-delivery.test.mjs`
Expected: `pass 4`, `fail 0`.

- [ ] **Step 3: Add the packaging script**

<details>
<summary><code>scripts/android-package.mjs</code> (68 lines)</summary>

```js
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { main, root, run } from './lib/process.mjs';
import { sha256 } from './lib/delivery.mjs';
import { createSboms } from './lib/sbom.mjs';
import { assertApk, channelOf, parseBadging, parseSigners, startHere } from './lib/android-delivery.mjs';

function buildTool(name) {
  const base = path.join(process.env.ANDROID_HOME ?? '', 'build-tools');
  const versions = existsSync(base) ? readdirSync(base).sort((left, right) => left.localeCompare(right, undefined, { numeric: true })) : [];
  const tool = versions.length ? path.join(base, versions.at(-1), name) : undefined;
  if (!tool || !existsSync(tool)) throw new Error(`Cannot find ${name} in ANDROID_HOME/build-tools.`);
  return tool;
}

main(() => {
  const channel = channelOf(process.env.RIVIAN_ANDROID_CHANNEL);
  const version = readFileSync(path.join(root, 'Cargo.toml'), 'utf8').match(/\[workspace\.package\][\s\S]*?version = "([^"]+)"/u)?.[1];
  const mobileVersion = readFileSync(path.join(root, 'mobile/Cargo.toml'), 'utf8').match(/^version = "([^"]+)"/m)?.[1];
  if (!version || version !== mobileVersion) throw new Error('mobile/Cargo.toml must carry the workspace package version.');
  // The included corresponding source must match the revision that was built.
  if (run('git', ['status', '--porcelain', '--untracked-files=normal'], { capture: true }).trim()) {
    throw new Error('Commit the source changes before packaging so the source archive matches the build.');
  }
  const revision = run('git', ['rev-parse', 'HEAD'], { capture: true }).trim();
  const outputs = path.join(root, 'mobile/gen/android/app/build/outputs/apk/universal/release');
  const built = existsSync(outputs) ? readdirSync(outputs).filter(name => name.endsWith('.apk')) : [];
  if (built.length !== 1 || built[0].endsWith('-unsigned.apk')) throw new Error('Expected exactly one signed universal release APK. Run node scripts/android-build.mjs first.');

  const certificate = parseSigners(run(buildTool('apksigner'), ['verify', '--print-certs', path.join(outputs, built[0])], { capture: true }));
  const badging = parseBadging(run(buildTool('aapt2'), ['dump', 'badging', path.join(outputs, built[0])], { capture: true }));
  assertApk({ badging, channel, version, certificate, expectedCertificate: process.env.RIVIAN_ANDROID_CERT_SHA256 });

  const output = path.join(root, 'dist/android');
  rmSync(output, { recursive: true, force: true });
  mkdirSync(output, { recursive: true });
  const apk = `my-rivian-data-${version}-android-${channel}.apk`;
  copyFileSync(path.join(outputs, built[0]), path.join(output, apk));
  copyFileSync(path.join(root, 'LICENSE'), path.join(output, 'LICENSE'));
  for (const notices of ['ANDROID-THIRD-PARTY-NOTICES.md', 'THIRD-PARTY-NOTICES.md']) copyFileSync(path.join(root, 'docs', notices), path.join(output, notices));
  run('git', ['archive', '--format=tar.gz', '--prefix=my-rivian-data-source/', `--output=${path.join(output, 'source.tar.gz')}`, revision]);

  const uiLock = JSON.parse(readFileSync(path.join(root, 'ui/package-lock.json'), 'utf8'));
  const toolLock = JSON.parse(readFileSync(path.join(root, 'mobile/package-lock.json'), 'utf8'));
  const npmLock = { packages: { ...uiLock.packages,
    ...Object.fromEntries(Object.entries(toolLock.packages ?? {}).filter(([location]) => location).map(([location, entry]) => [`mobile/${location}`, { ...entry, dev: true }])) } };
  const sboms = createSboms({ version, revision, npmLock,
    cargoLock: readFileSync(path.join(root, 'mobile/Cargo.lock'), 'utf8'),
    notices: readFileSync(path.join(root, 'docs/ANDROID-THIRD-PARTY-NOTICES.md'), 'utf8') });
  for (const [format, content] of Object.entries(sboms)) writeFileSync(path.join(output, `SBOM.${format}.json`), JSON.stringify(content, null, 2) + '\n');

  writeFileSync(path.join(output, 'BUILD.json'), JSON.stringify({
    version, revision, platform: 'android', channel, apk, sha256: sha256(path.join(output, apk)),
    application: { id: badging.applicationId, version_code: badging.versionCode, min_sdk: badging.minSdk, target_sdk: badging.targetSdk, abis: badging.abis, debuggable: false },
    signing: { certificate_sha256: certificate,
      publisher: channel === 'release' ? 'Matches the expected release certificate digest supplied to this build' : 'none: throwaway development key generated for this build' },
    source: { file: 'source.tar.gz', sha256: sha256(path.join(output, 'source.tar.gz')) },
    locks: { cargo_mobile: sha256(path.join(root, 'mobile/Cargo.lock')), cargo_desktop: sha256(path.join(root, 'Cargo.lock')),
      npm_ui: sha256(path.join(root, 'ui/package-lock.json')), npm_mobile: sha256(path.join(root, 'mobile/package-lock.json')) },
    tools: { rust: run('rustc', ['--version'], { capture: true }).trim(), node: process.version },
    ci: process.env.GITHUB_ACTIONS === 'true' ? { repository: process.env.GITHUB_REPOSITORY, workflow: process.env.GITHUB_WORKFLOW, runId: process.env.GITHUB_RUN_ID } : null,
    reproducibility: 'Clean HEAD and locked dependencies; rebuild required. Byte-for-byte reproducibility is not claimed.',
  }, null, 2) + '\n');
  writeFileSync(path.join(output, 'START-HERE.txt'), startHere({ version, revision, channel, apk, certificate }));
  const files = readdirSync(output).sort();
  writeFileSync(path.join(output, 'SHA256SUMS'), files.map(name => `${sha256(path.join(output, name))}  ${name}\n`).join(''));
  console.log(`\nAndroid ${channel} bundle created in ${output}`);
});
```

</details>

- [ ] **Step 4: Add the smoke test**

<details>
<summary><code>scripts/android-smoke.mjs</code> (106 lines)</summary>

```js
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { main, root, run } from './lib/process.mjs';

// Installs the packaged APK on an emulator or attached device and checks what
// can be observed without an account: both launcher entries, the mode restart,
// sample views, session end and reopen, Close app and the hardened manifest.
// It never signs in and proves nothing about a real account or vehicle.
//
//   node scripts/android-smoke.mjs                    use the attached device or running emulator
//   node scripts/android-smoke.mjs --start-emulator   create and boot a headless API 34 emulator first

const sdk = process.env.ANDROID_HOME ?? '';
const adb = path.join(sdk, 'platform-tools/adb');
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const shell = (...args) => run(adb, ['shell', ...args], { capture: true });

async function until(description, probe, seconds = 90) {
  for (let elapsed = 0; elapsed < seconds; elapsed += 2) {
    try { const value = probe(); if (value) return value; } catch { /* Retry until the deadline. */ }
    await sleep(2000);
  }
  throw new Error(`Timed out waiting for: ${description}`);
}

/** Visible text of the current screen, including WebView content. */
function screen() {
  shell('uiautomator', 'dump', '/sdcard/window.xml');
  return shell('cat', '/sdcard/window.xml');
}
const shows = text => () => screen().includes(text);

/** Tap the first node whose text or description equals `label`. */
function tap(label) {
  const node = [...screen().matchAll(/<node [^>]*>/g)].map(match => match[0])
    .find(row => row.includes(`text="${label}"`) || row.includes(`content-desc="${label}"`));
  const bounds = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (!bounds) throw new Error(`Cannot find "${label}" on screen.`);
  shell('input', 'tap', String((Number(bounds[1]) + Number(bounds[3])) / 2), String((Number(bounds[2]) + Number(bounds[4])) / 2));
}

async function startEmulator() {
  const image = 'system-images;android-34;google_apis;x86_64';
  const tools = path.join(sdk, 'cmdline-tools/latest/bin');
  run(path.join(tools, 'sdkmanager'), ['--install', image, 'emulator', 'platform-tools']);
  run(path.join(tools, 'avdmanager'), ['create', 'avd', '--force', '--name', 'my-rivian-data-smoke', '--package', image, '--device', 'pixel_6']);
  spawn(path.join(sdk, 'emulator/emulator'), ['-avd', 'my-rivian-data-smoke', '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-gpu', 'swiftshader_indirect'],
    { detached: true, stdio: 'ignore' }).unref();
  run(adb, ['wait-for-device']);
  await until('emulator boot', () => shell('getprop', 'sys.boot_completed').trim() === '1', 600);
}

main(async () => {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--start-emulator')) throw new Error('Usage: node scripts/android-smoke.mjs [--start-emulator]');
  if (!existsSync(adb)) throw new Error('Set ANDROID_HOME to an SDK with platform-tools.');
  const bundle = path.join(root, 'dist/android');
  const apk = existsSync(bundle) ? readdirSync(bundle).find(name => name.endsWith('.apk')) : undefined;
  if (!apk) throw new Error('No packaged APK. Run node scripts/android-package.mjs first.');
  const id = apk.includes('-android-release') ? 'org.myriviandata.app' : 'org.myriviandata.app.dev';
  if (args.includes('--start-emulator')) await startEmulator();

  try { run(adb, ['uninstall', id], { capture: true }); } catch { /* Not installed yet. */ }
  run(adb, ['install', path.join(bundle, apk)]);

  // Hardened package: not debuggable, no backup, one permission, two exported entries only.
  const dump = shell('dumpsys', 'package', id);
  if (/\bDEBUGGABLE\b/.test(dump)) throw new Error('The installed package is debuggable.');
  if (/\bALLOW_BACKUP\b/.test(dump)) throw new Error('The installed package allows backup.');
  const requested = dump.match(/requested permissions:\s*\n((?:\s+\S+\n)+)/)?.[1].trim().split(/\s+/) ?? [];
  if (requested.filter(name => name.startsWith('android.permission.')).join(',') !== 'android.permission.INTERNET') {
    throw new Error(`Unexpected permissions: ${requested.join(', ')}`);
  }
  let runAs = '';
  try { runAs = shell('run-as', id, 'id'); } catch { /* Expected: refused for a non-debuggable app. */ }
  if (runAs.includes('uid=')) throw new Error('run-as succeeded: the app is debuggable.');

  // Sample launcher entry: fictional vehicles, no sign-in form.
  shell('am', 'start', '-W', '-n', `${id}/org.myriviandata.app.SampleLauncher`);
  await until('sample overview', shows('Offline demo'));
  await until('sample vehicle', shows('Demo R1T'));
  if (screen().includes('Connect your Rivian account')) throw new Error('Sample mode offered a sign-in form.');
  const samplePid = shell('pidof', id).trim();

  // End the session, then open a new one without restarting the app.
  tap('End session');
  await until('ended session', shows('Open a new session'));
  tap('Open a new session');
  await until('reopened sample session', shows('Demo R1T'));

  // The other launcher entry restarts the process; the mode never changes in place.
  shell('am', 'start', '-n', `${id}/org.myriviandata.app.MainActivity`);
  await until('mode switch prompt', shows('Switch modes?'));
  tap('Restart');
  await until('live sign-in form', shows('Connect your Rivian account'));
  const livePid = shell('pidof', id).trim();
  if (!livePid || livePid === samplePid) throw new Error('Switching modes did not start a new process.');
  if (screen().includes('Offline demo')) throw new Error('Live mode showed sample content.');

  // Close app ends the process.
  tap('Close app');
  await until('process exit', () => { try { return shell('pidof', id).trim() === ''; } catch { return true; } }, 30);
  console.log('\nPASS: install, hardened package flags, sample entry, session end and reopen, mode restart, live sign-in form, Close app.');
  console.log('No Rivian account was used. Real sign-in, live updates and remembered sign-in need owner acceptance on a device.');
});
```

</details>

- [ ] **Step 5: Package and test locally when an SDK is available**

```bash
git add -A && git commit -m "Add Android packaging and smoke test"
node scripts/android-dev-key.mjs
node scripts/android-build.mjs
node scripts/android-package.mjs
(cd dist/android && sha256sum --check SHA256SUMS)
node scripts/android-smoke.mjs --start-emulator
```

Expected: `Android development bundle created in .../dist/android`; every line of `sha256sum` ends in `OK`; the smoke test ends with `PASS: install, hardened package flags, sample entry, session end and reopen, mode restart, live sign-in form, Close app.` Packaging needs a committed tree because the bundle includes the source for `HEAD`. The smoke test reads on-screen text through the accessibility tree; if a label differs on the emulator image, correct the expected text in `scripts/android-smoke.mjs` to the label the interface actually shows, never the other way round.

- [ ] **Step 6: Extend the workflow**

Append to the steps of `.github/workflows/android.yml`:

<details>
<summary><code>.github/workflows/android.yml (append)</code> (16 lines)</summary>

```yaml
      - name: Package APK, checksums, SBOMs, notices and corresponding source
        run: node scripts/android-package.mjs
      - name: Allow hardware acceleration for the emulator
        run: |
          echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules
          sudo udevadm control --reload-rules
          sudo udevadm trigger --name-match=kvm
      - name: Emulator smoke test of the packaged APK
        run: node scripts/android-smoke.mjs --start-emulator
      - name: Upload development APK bundle
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: my-rivian-data-Android-development
          path: dist/android/*
          if-no-files-found: error
          retention-days: 7
```

</details>

- [ ] **Step 7: Keep the mobile dependencies under Dependabot**

Append to `updates:` in `.github/dependabot.yml`:

<details>
<summary><code>.github/dependabot.yml (append)</code> (33 lines)</summary>

```yaml
  - package-ecosystem: cargo
    directory: /mobile
    schedule:
      interval: cron
      cronjob: "52 6 * * *"
    commit-message:
      prefix: "deps"
    groups:
      mobile-cargo-minor-and-patch:
        update-types: [minor, patch]

  - package-ecosystem: npm
    directory: /mobile
    schedule:
      interval: cron
      cronjob: "52 6 * * *"
    commit-message:
      prefix: "deps"
    versioning-strategy: increase
    groups:
      mobile-npm-minor-and-patch:
        update-types: [minor, patch]

  - package-ecosystem: gradle
    directory: /mobile/gen/android
    schedule:
      interval: cron
      cronjob: "52 6 * * *"
    commit-message:
      prefix: "deps"
    groups:
      android-gradle:
        patterns: ["*"]
```

</details>

- [ ] **Step 8: Push and read the run**

```bash
git add .github scripts
git commit -m "Package, smoke-test and upload the Android development bundle in CI"
git push
```

Expected: the workflow uploads the artifact `my-rivian-data-Android-development`. Download it and confirm `sha256sum --check SHA256SUMS` passes on the extracted files.

### Task 10: Signed release-candidate workflow

**Files:**
- Create: `scripts/lib/gpg.mjs`, `scripts/tests/gpg.test.mjs`, `scripts/sign-android-manifest.mjs`, `.github/workflows/android-release.yml`
- Modify: `scripts/sign-release-manifest.mjs`

**Interfaces:**
- Consumes: the Task 9 bundle with `BUILD.json.channel == "release"`; secrets `RIVIAN_ANDROID_KEYSTORE_BASE64`, `RIVIAN_ANDROID_KEYSTORE_PASSWORD`, `RIVIAN_ANDROID_KEY_ALIAS`, `RIVIAN_ANDROID_CERT_SHA256`, `RIVIAN_RELEASE_GPG_KEY`, `RIVIAN_RELEASE_GPG_PASSPHRASE` in the `android-release` environment.
- Produces: `signManifest({ manifest, armoredKey, passphrase, publicKeyFile }) -> fingerprint`; `RELEASE-SHA256SUMS`, `RELEASE-SHA256SUMS.asc` and `RELEASE-PUBLIC-KEY.asc` in the bundle; the artifact `verified-signed-android-release-candidate`. No tag, release or upload elsewhere.

- [ ] **Step 1: Write the failing signing test**

<details>
<summary><code>scripts/tests/gpg.test.mjs</code> (33 lines)</summary>

```js
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { signManifest } from '../lib/gpg.mjs';

const available = spawnSync('gpg', ['--version'], { encoding: 'utf8' }).status === 0;

test('a checksum manifest is signed by exactly one throwaway key and verified', { skip: !available && 'gpg is not installed' }, () => {
  const work = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-gpg-test-'));
  try {
    const home = path.join(work, 'home');
    const gpg = args => {
      const result = spawnSync('gpg', ['--homedir', home, '--batch', '--pinentry-mode', 'loopback', '--passphrase', 'test-passphrase', ...args], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout;
    };
    spawnSync('mkdir', ['-m', '700', home]);
    gpg(['--quick-generate-key', 'Synthetic test key <test@example.invalid>', 'ed25519', 'sign', '1d']);
    const armoredKey = gpg(['--armor', '--export-secret-keys']);
    const manifest = path.join(work, 'RELEASE-SHA256SUMS');
    writeFileSync(manifest, `${'0'.repeat(64)}  example.apk\n`);
    const publicKeyFile = path.join(work, 'RELEASE-PUBLIC-KEY.asc');
    const fingerprint = signManifest({ manifest, armoredKey, passphrase: 'test-passphrase', publicKeyFile });
    assert.match(fingerprint, /^[A-F0-9]{40,64}$/);
    assert.match(readFileSync(`${manifest}.asc`, 'utf8'), /BEGIN PGP SIGNATURE/);
    assert.match(readFileSync(publicKeyFile, 'utf8'), /BEGIN PGP PUBLIC KEY BLOCK/);
    assert.throws(() => signManifest({ manifest, armoredKey, passphrase: 'wrong-passphrase', publicKeyFile }), /signing\/verification failed/);
    assert.throws(() => signManifest({ manifest, armoredKey: 'not a key', passphrase: 'x', publicKeyFile }), /signing\/verification failed/);
  } finally { rmSync(work, { recursive: true, force: true }); }
});
```

</details>

Run: `node --test scripts/tests/gpg.test.mjs`
Expected: FAIL with `Cannot find module` for `../lib/gpg.mjs`.

- [ ] **Step 2: Extract the signing routine and reuse it for desktop**

<details>
<summary><code>scripts/lib/gpg.mjs</code> (31 lines)</summary>

```js
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Detach-sign `manifest` with the single private key in `armoredKey`, verify the
 * signature, and write the public key beside it. The key lives only in a
 * temporary keyring that is removed afterwards. Returns the key fingerprint.
 */
export function signManifest({ manifest, armoredKey, passphrase, publicKeyFile }) {
  const temporary = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-release-key-'));
  const gpg = (args, input) => {
    const result = spawnSync('gpg', ['--homedir', temporary, '--batch', ...args], { shell: false, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] });
    if (result.error || result.status !== 0) throw new Error('Release manifest signing/verification failed; no publishable candidate.');
    return result.stdout;
  };
  try {
    const key = path.join(temporary, 'private-key.asc');
    writeFileSync(key, armoredKey, { mode: 0o600 });
    gpg(['--import', key]);
    const keys = gpg(['--with-colons', '--list-secret-keys']);
    if (keys.split('\n').filter(line => line.startsWith('sec:')).length !== 1) throw new Error('Exactly one release signing key is required.');
    const fingerprint = keys.split('\n').find(line => line.startsWith('fpr:'))?.split(':')[9];
    if (!/^[A-F0-9]{40,64}$/.test(fingerprint ?? '')) throw new Error('No release signing key fingerprint.');
    gpg(['--yes', '--pinentry-mode', 'loopback', '--passphrase-fd', '0', '--local-user', fingerprint, '--armor', '--detach-sign', '--output', `${manifest}.asc`, manifest], `${passphrase}\n`);
    gpg(['--verify', `${manifest}.asc`, manifest]);
    writeFileSync(publicKeyFile, gpg(['--armor', '--export', fingerprint]));
    return fingerprint;
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}
```

</details>

<details>
<summary><code>git diff -- scripts/sign-release-manifest.mjs</code> (44 lines)</summary>

```diff
diff --git a/scripts/sign-release-manifest.mjs b/scripts/sign-release-manifest.mjs
index ea3529d..56ccf4a 100644
--- a/scripts/sign-release-manifest.mjs
+++ b/scripts/sign-release-manifest.mjs
@@ -1,10 +1,9 @@
-import { spawnSync } from 'node:child_process';
-import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
-import os from 'node:os';
+import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
 import path from 'node:path';
 import { main, root, run } from './lib/process.mjs';
 import { sha256 } from './lib/delivery.mjs';
 import { validateCandidateBuilds } from './lib/release.mjs';
+import { signManifest } from './lib/gpg.mjs';
 
 main(() => {
   if (!process.env.RIVIAN_RELEASE_GPG_KEY || !process.env.RIVIAN_RELEASE_GPG_PASSPHRASE) throw new Error('Signed release manifest blocked: GPG CI secrets are required.');
@@ -26,23 +25,7 @@ main(() => {
   writeFileSync(path.join(directory, 'RELEASE.json'), JSON.stringify({ version, revision, platforms: builds.map(build => `${build.platform}/${build.architecture}`), status: 'signed-candidate-not-published', checksumManifest: 'RELEASE-SHA256SUMS', unsignedNativeLinux: 'Authenticity is provided by the detached checksum-manifest signature.' }, null, 2) + '\n');
   // Include release metadata in the signed checksum manifest too.
   writeFileSync(manifest, readFileSync(manifest, 'utf8') + `${sha256(path.join(directory, 'RELEASE.json'))}  RELEASE.json\n`);
-  const temporary = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-release-key-'));
-  const gpg = (args, input) => {
-    const result = spawnSync('gpg', ['--homedir', temporary, '--batch', ...args], { shell: false, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] });
-    if (result.error || result.status !== 0) throw new Error('Release manifest signing/verification failed; no publishable candidate.');
-    return result.stdout;
-  };
-  try {
-    const key = path.join(temporary, 'private-key.asc');
-    writeFileSync(key, process.env.RIVIAN_RELEASE_GPG_KEY, { mode: 0o600 });
-    gpg(['--import', key]);
-    const keys = gpg(['--with-colons', '--list-secret-keys']);
-    if (keys.split('\n').filter(line => line.startsWith('sec:')).length !== 1) throw new Error('Exactly one release signing key is required.');
-    const fingerprint = keys.split('\n').find(line => line.startsWith('fpr:'))?.split(':')[9];
-    if (!/^[A-F0-9]{40,64}$/.test(fingerprint ?? '')) throw new Error('No release signing key fingerprint.');
-    gpg(['--yes', '--pinentry-mode', 'loopback', '--passphrase-fd', '0', '--local-user', fingerprint, '--armor', '--detach-sign', '--output', `${manifest}.asc`, manifest], `${process.env.RIVIAN_RELEASE_GPG_PASSPHRASE}\n`);
-    gpg(['--verify', `${manifest}.asc`, manifest]);
-    writeFileSync(path.join(directory, 'RELEASE-PUBLIC-KEY.asc'), gpg(['--armor', '--export', fingerprint]));
-    console.log(`Verified signed release candidate; GPG fingerprint ${fingerprint}. No release was created or published.`);
-  } finally { rmSync(temporary, { recursive: true, force: true }); }
+  const fingerprint = signManifest({ manifest, armoredKey: process.env.RIVIAN_RELEASE_GPG_KEY, passphrase: process.env.RIVIAN_RELEASE_GPG_PASSPHRASE,
+    publicKeyFile: path.join(directory, 'RELEASE-PUBLIC-KEY.asc') });
+  console.log(`Verified signed release candidate; GPG fingerprint ${fingerprint}. No release was created or published.`);
 });
```

</details>

Run: `node --test scripts/tests/*.test.mjs`
Expected: all pass (two existing Windows-only tests are skipped on other hosts).

- [ ] **Step 3: Add the Android manifest signer and the workflow**

<details>
<summary><code>scripts/sign-android-manifest.mjs</code> (32 lines)</summary>

```js
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { main, root, run } from './lib/process.mjs';
import { sha256 } from './lib/delivery.mjs';
import { signManifest } from './lib/gpg.mjs';

// Signs the checksum manifest of a verified Android release-candidate bundle.
// It publishes nothing. Authenticity still depends on verifying the key
// fingerprint through a channel other than the download itself.
main(() => {
  if (!process.env.RIVIAN_RELEASE_GPG_KEY || !process.env.RIVIAN_RELEASE_GPG_PASSPHRASE) throw new Error('Signed Android manifest blocked: GPG CI secrets are required.');
  if (process.argv.length !== 3) throw new Error('Use sign-android-manifest.mjs LOCAL_BUNDLE_DIRECTORY.');
  const directory = path.resolve(root, process.argv[2]);
  const names = readdirSync(directory).sort();
  if (names.some(name => !/^[A-Za-z0-9._-]+$/.test(name))) throw new Error('Unexpected bundle file names.');
  const build = JSON.parse(readFileSync(path.join(directory, 'BUILD.json'), 'utf8'));
  const revision = run('git', ['rev-parse', 'HEAD'], { capture: true }).trim();
  if (build.platform !== 'android' || build.channel !== 'release' || build.revision !== revision || build.application?.debuggable !== false) {
    throw new Error('Only a release-channel Android bundle built from this revision can be signed.');
  }
  for (const line of readFileSync(path.join(directory, 'SHA256SUMS'), 'utf8').trim().split('\n')) {
    const match = /^([a-f0-9]{64})  ([A-Za-z0-9._-]+)$/.exec(line);
    if (!match || sha256(path.join(directory, match[2])) !== match[1]) throw new Error('Bundle integrity check failed.');
  }
  if (sha256(path.join(directory, build.apk)) !== build.sha256) throw new Error('BUILD.json does not describe the packaged APK.');
  const manifest = path.join(directory, 'RELEASE-SHA256SUMS');
  writeFileSync(manifest, [...names, 'SHA256SUMS'].filter((name, index, all) => all.indexOf(name) === index).sort()
    .map(name => `${sha256(path.join(directory, name))}  ${name}\n`).join(''));
  const fingerprint = signManifest({ manifest, armoredKey: process.env.RIVIAN_RELEASE_GPG_KEY, passphrase: process.env.RIVIAN_RELEASE_GPG_PASSPHRASE,
    publicKeyFile: path.join(directory, 'RELEASE-PUBLIC-KEY.asc') });
  console.log(`Verified signed Android release candidate; GPG fingerprint ${fingerprint}; APK signer ${build.signing.certificate_sha256}. Nothing was published.`);
});
```

</details>

<details>
<summary><code>.github/workflows/android-release.yml</code> (82 lines)</summary>

```yaml
name: Build signed Android release candidate

# No tag/push trigger and no publication. A maintainer must deliberately
# dispatch this workflow. Missing credentials fail before anything is built.
on:
  workflow_dispatch:

permissions:
  contents: read

jobs:
  signing-preflight:
    runs-on: ubuntu-24.04
    environment: android-release
    steps:
      - name: Require keystore, expected certificate and manifest-signing credentials
        env:
          RIVIAN_ANDROID_KEYSTORE_BASE64: ${{ secrets.RIVIAN_ANDROID_KEYSTORE_BASE64 }}
          RIVIAN_ANDROID_KEYSTORE_PASSWORD: ${{ secrets.RIVIAN_ANDROID_KEYSTORE_PASSWORD }}
          RIVIAN_ANDROID_KEY_ALIAS: ${{ secrets.RIVIAN_ANDROID_KEY_ALIAS }}
          RIVIAN_ANDROID_CERT_SHA256: ${{ secrets.RIVIAN_ANDROID_CERT_SHA256 }}
          RIVIAN_RELEASE_GPG_KEY: ${{ secrets.RIVIAN_RELEASE_GPG_KEY }}
          RIVIAN_RELEASE_GPG_PASSPHRASE: ${{ secrets.RIVIAN_RELEASE_GPG_PASSPHRASE }}
        run: |
          python3 - <<'PY'
          import os
          names = ['RIVIAN_ANDROID_KEYSTORE_BASE64', 'RIVIAN_ANDROID_KEYSTORE_PASSWORD', 'RIVIAN_ANDROID_KEY_ALIAS', 'RIVIAN_ANDROID_CERT_SHA256', 'RIVIAN_RELEASE_GPG_KEY', 'RIVIAN_RELEASE_GPG_PASSPHRASE']
          missing = [name for name in names if not os.environ.get(name)]
          if missing:
              raise SystemExit('Android release signing blocked: missing ' + ', '.join(missing))
          PY
  candidate:
    needs: signing-preflight
    runs-on: ubuntu-24.04
    environment: android-release
    timeout-minutes: 90
    env:
      RIVIAN_ANDROID_CHANNEL: release
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: '24'
      - name: Use the runner's JDK 21 and newest installed NDK
        run: |
          test -d "$JAVA_HOME_21_X64" && test -d "$ANDROID_NDK_LATEST_HOME"
          echo "JAVA_HOME=$JAVA_HOME_21_X64" >> "$GITHUB_ENV"
          echo "NDK_HOME=$ANDROID_NDK_LATEST_HOME" >> "$GITHUB_ENV"
      - run: rustup toolchain install 1.101.0 --profile minimal --component rustfmt --component clippy --target wasm32-unknown-unknown --target aarch64-linux-android --target armv7-linux-androideabi --target x86_64-linux-android
      - run: sudo apt-get update && sudo apt-get install -y libwebkit2gtk-4.1-dev
      - run: node scripts/setup.mjs
      - run: node scripts/android-verify.mjs
      - name: Write the release keystore outside the repository
        env:
          RIVIAN_ANDROID_KEYSTORE_BASE64: ${{ secrets.RIVIAN_ANDROID_KEYSTORE_BASE64 }}
          RIVIAN_ANDROID_KEYSTORE_PASSWORD: ${{ secrets.RIVIAN_ANDROID_KEYSTORE_PASSWORD }}
          RIVIAN_ANDROID_KEY_ALIAS: ${{ secrets.RIVIAN_ANDROID_KEY_ALIAS }}
        run: |
          umask 077
          printf '%s' "$RIVIAN_ANDROID_KEYSTORE_BASE64" | base64 --decode > "$RUNNER_TEMP/release.jks"
          printf 'storeFile=%s\npassword=%s\nkeyAlias=%s\nchannel=release\n' "$RUNNER_TEMP/release.jks" "$RIVIAN_ANDROID_KEYSTORE_PASSWORD" "$RIVIAN_ANDROID_KEY_ALIAS" > mobile/gen/android/keystore.properties
      - run: node scripts/android-build.mjs
      - name: Package and require the expected signer certificate
        env:
          RIVIAN_ANDROID_CERT_SHA256: ${{ secrets.RIVIAN_ANDROID_CERT_SHA256 }}
        run: node scripts/android-package.mjs
      - name: Remove signing material
        if: always()
        run: rm -f "$RUNNER_TEMP/release.jks" mobile/gen/android/keystore.properties
      - name: Sign the checksum manifest
        env:
          RIVIAN_RELEASE_GPG_KEY: ${{ secrets.RIVIAN_RELEASE_GPG_KEY }}
          RIVIAN_RELEASE_GPG_PASSPHRASE: ${{ secrets.RIVIAN_RELEASE_GPG_PASSPHRASE }}
        run: node scripts/sign-android-manifest.mjs dist/android
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: verified-signed-android-release-candidate
          path: dist/android/*
          if-no-files-found: error
          retention-days: 7
```

</details>

- [ ] **Step 4: Prove the workflow fails closed**

```bash
git add scripts .github/workflows/android-release.yml
git commit -m "Add fail-closed signed Android release-candidate workflow"
git push
```

Dispatch **Build signed Android release candidate** before any secret exists.
Expected: the `signing-preflight` job fails with `Android release signing blocked: missing ...` and the `candidate` job does not start. A successful signed run requires the maintainer's keystore and is recorded in `docs/STATUS.md` only after it has actually happened.
