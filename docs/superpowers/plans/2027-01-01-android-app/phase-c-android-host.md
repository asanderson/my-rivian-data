# Android App Phase C: Android Host

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Link the shared application service into a Tauri Android app with fixed commands, a Keystore-protected remembered session, two launcher entries and a first APK build in CI.

**Architecture:** `mobile/` is a separate Cargo workspace whose `rivian-mobile` crate registers 21 fixed commands that delegate to `rivian_app::AppService<()>`. A capability file grants only those commands to the bundled interface. A small Kotlin shell reports the launcher entry that started the process and closes or restarts the app. `rivian-api` gains an Android Keystore credential backend in its existing vault module.

**Tech Stack:** Rust 1.101.0 (edition 2024), Tokio, Tauri 2.13, React 19 with TypeScript, Kotlin with the Android Gradle plugin, Node 24 build scripts, GitHub Actions.

**Spec:** [`docs/superpowers/specs/2027-01-01-android-app-design.md`](../../specs/2027-01-01-android-app-design.md) · **Index:** [`2027-01-01-android-app.md`](../2027-01-01-android-app.md)

> **Status: implemented, except Task 7, Step 8.** Tasks 5 to 8 and an added Task 5a are done and reviewed. A development APK builds in CI; the app has never been started on an emulator or device. The committed code supersedes the code blocks in this file; do not copy from them. [As built](#as-built) lists what changed.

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


Requires Phase A (shared service) and Phase B (interface seam).

**Verified on 2027-01-01** in the scratch copy: the mobile crate builds on the
Linux host, passes clippy with warnings denied and passes 4 command tests through
Tauri's mock runtime with the real configuration and capability file (foreign
origins refused); `node scripts/android-verify.mjs` passes end to end; lock parity passes with the recipe below; the notices generator
indexes all 502 locked packages; the Android-only Rust (plugin bridge, pause
event, Keystore store calls) passes `cargo check --target aarch64-linux-android`
in isolation; `tauri android init` and `tauri icon` produced the project files
edited below.

**Not verified there:** the Android SDK and NDK could not be downloaded, so the
full cross-compile (`ring` needs the NDK C compiler), the Gradle build and the
Kotlin code are first compiled in Task 7 on a machine with the SDK, or by the
Task 8 workflow.

## File structure

| File | Responsibility |
| --- | --- |
| `mobile/Cargo.toml`, `mobile/Cargo.lock` | Separate workspace and lock for the Tauri host |
| `mobile/build.rs`, `mobile/src/command_names.rs` | The fixed command list and the access-control manifest generated from it |
| `mobile/src/commands.rs` | One command per local route, delegating to `AppService` |
| `mobile/src/lib.rs` | Handler registration, lifecycle hooks, Android entry point |
| `mobile/src/shell.rs` | Rust bridge to the Kotlin shell (Android only) |
| `mobile/src/tests.rs` | Command tests on Tauri's mock runtime |
| `mobile/tauri.conf.json`, `mobile/capabilities/main.json` | Bundle identity, CSP and the only capability |
| `mobile/gen/android/**` | Android project, manifest, Kotlin shell, signing and channel configuration |
| `scripts/lib/lock-parity.mjs`, `scripts/check-mobile-lock.mjs` | Shared crates resolve identically in both locks |
| `scripts/lib/android-notices.mjs`, `scripts/android-notices.mjs` | Notices index and license files for the mobile lock |
| `scripts/android-verify.mjs`, `scripts/android-dev-key.mjs`, `scripts/android-build.mjs` | Host checks, throwaway signing key, APK build |
| `crates/rivian-api/src/vault.rs` | Adds the Android Keystore backend |

### Task 5: Mobile host crate, lock parity and notices

**Files:**
- Create: `mobile/Cargo.toml`, `mobile/Cargo.lock`, `mobile/build.rs`, `mobile/tauri.conf.json`, `mobile/capabilities/main.json`, `mobile/icons/icon.png`, `mobile/.gitignore`, `mobile/package.json`, `mobile/package-lock.json`, `mobile/src/{command_names,commands,lib,shell,tests}.rs`
- Create: `scripts/lib/lock-parity.mjs`, `scripts/check-mobile-lock.mjs`, `scripts/tests/lock-parity.test.mjs`, `scripts/lib/android-notices.mjs`, `scripts/android-notices.mjs`, `scripts/tests/android-notices.test.mjs`, `scripts/android-verify.mjs`
- Create: `docs/ANDROID-THIRD-PARTY-NOTICES.md` and new directories under `docs/dependency-licenses/`
- Modify: `scripts/lib/process.mjs`, `scripts/build.mjs`, `Cargo.lock`, `docs/THIRD-PARTY-NOTICES.md`, `ui/tests/host.test.ts`

**Interfaces:**
- Consumes: `rivian_app::{AppService, Admission, Mode, ServiceError, requests}` (Phase A); `NATIVE_ROUTES` (Phase B).
- Produces:
  - `rivian_mobile::COMMANDS: &[&str]` (21 names), `Service = AppService<()>`, `configure<R: Runtime>(tauri::Builder<R>) -> tauri::Builder<R>`, `install<R: Runtime>(&AppHandle<R>, Service)`, and on Android `run()`
  - Commands. Without a body: `about`, `local_session`, `catalog`, `vehicles`, `account`, `account_vault`, `telemetry_snapshot`. With one argument `body: serde_json::Value`: `end_session`, `close_app`, `account_remember`, `account_login`, `account_otp`, `account_resend`, `account_logout`, `validate`, `execute`, `admit_document`, `prepare_command`, `execute_command`, `telemetry_start`, `telemetry_stop`. Every command returns `Result<Value, ServiceError>` except `about`, which returns `Value`.
  - `shell::Shell<R>` with `launch_mode() -> Result<Mode, &'static str>` and `close_app() -> Result<(), &'static str>`, calling Kotlin commands `launchMode` (reply `{ "mode": "live" | "demo" }`) and `closeApp` on class `org.myriviandata.app.ShellPlugin` (Task 7)
  - `run(command, args, { capture, cwd, env })` in `scripts/lib/process.mjs`; `node scripts/build.mjs --ui-only`
  - `node scripts/check-mobile-lock.mjs`, `node scripts/android-notices.mjs [--check]`, `node scripts/android-verify.mjs`

On Linux, install the headers Tauri's runtime crate needs even for tests:
`sudo apt-get update && sudo apt-get install -y libwebkit2gtk-4.1-dev`.

- [x] **Step 1: Let build scripts run in another directory and build only the interface**

<details>
<summary><code>git diff -- scripts/lib/process.mjs scripts/build.mjs</code> (41 lines)</summary>

```diff
diff --git a/scripts/build.mjs b/scripts/build.mjs
index fc6cb37..42284d3 100644
--- a/scripts/build.mjs
+++ b/scripts/build.mjs
@@ -4,6 +4,8 @@ import { main, npm, root, run } from './lib/process.mjs';
 import { requireToolchain } from './lib/toolchain.mjs';
 
 main(() => {
+  const args = process.argv.slice(2);
+  if (args.some(arg => arg !== '--ui-only')) throw new Error('Usage: node scripts/build.mjs [--ui-only]');
   requireToolchain();
   if (!existsSync(path.join(root, 'ui/node_modules'))) throw new Error('UI dependencies are missing. Run node scripts/setup.mjs first.');
   run('cargo', ['build', '-p', 'rivian-wasm', '--target', 'wasm32-unknown-unknown', '--release', '--locked']);
@@ -12,6 +14,8 @@ main(() => {
     'target/wasm32-unknown-unknown/release/rivian_wasm.wasm',
   ]);
   npm(['run', 'build', '--prefix', 'ui']);
+  // The mobile host embeds the same interface bundle and needs no desktop executable.
+  if (args.includes('--ui-only')) { console.log('\nInterface bundle: ui/dist'); return; }
   run('cargo', ['build', '-p', 'rivian-host', '--release', '--locked']);
   const executable = path.join(root, 'target/release', process.platform === 'win32' ? 'my-rivian-data.exe' : 'my-rivian-data');
   console.log(`\nSelf-contained application: ${executable}\nRun it to sign in locally, or add --demo to explore fictional data.`);
diff --git a/scripts/lib/process.mjs b/scripts/lib/process.mjs
index bd07036..a88db9f 100644
--- a/scripts/lib/process.mjs
+++ b/scripts/lib/process.mjs
@@ -5,10 +5,12 @@ import { fileURLToPath } from 'node:url';
 
 export const root = fileURLToPath(new URL('../../', import.meta.url));
 
-export function run(command, args, { capture = false } = {}) {
+export function run(command, args, { capture = false, cwd = root, env } = {}) {
   if (!capture) console.log(`> ${command} ${args.join(' ')}`);
   const result = spawnSync(command, args, {
-    cwd: root,
+    cwd,
+    ...(env ? { env: { ...process.env, ...env } } : {}),
+    maxBuffer: 64 * 1_048_576,
     shell: false,
     windowsHide: true,
     encoding: 'utf8',
```

</details>

Run: `node scripts/build.mjs --ui-only`
Expected: ends with `Interface bundle: ui/dist` and does not compile `rivian-host`.

- [x] **Step 2: Write the failing lock-parity test**

<details>
<summary><code>scripts/tests/lock-parity.test.mjs</code> (16 lines)</summary>

```js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closure, parseLock, sharedMismatches } from '../lib/lock-parity.mjs';

const lock = (entries) => entries.map(([name, version, dependencies = []]) =>
  `[[package]]\nname = "${name}"\nversion = "${version}"\n${name.startsWith('rivian-') ? '' : 'source = "registry+https://github.com/rust-lang/crates.io-index"\n'}${dependencies.length ? `dependencies = [\n${dependencies.map(dependency => ` "${dependency}",\n`).join('')}]\n` : ''}`).join('\n');

test('shared crates must resolve to the same versions in the desktop and mobile locks', () => {
  const desktop = lock([['rivian-app', '0.2.0', ['rivian-api']], ['rivian-api', '0.2.0', ['tokio', 'keyring']], ['tokio', '1.55.1', ['bytes']], ['bytes', '1.12.1'], ['keyring', '3.6.3'], ['axum', '0.8.9']]);
  const aligned = lock([['rivian-app', '0.2.0', ['rivian-api']], ['rivian-api', '0.2.0', ['tokio']], ['tokio', '1.55.1', ['bytes']], ['bytes', '1.12.1'], ['tauri', '2.13.1', ['bytes']]]);
  assert.deepEqual(sharedMismatches(desktop, aligned), []);
  const drifted = aligned.replace('version = "1.12.1"', 'version = "1.12.2"');
  assert.deepEqual(sharedMismatches(desktop, drifted), [{ name: 'bytes', desktop: ['1.12.1'], mobile: ['1.12.2'] }]);
  assert.deepEqual([...closure(parseLock(desktop), 'rivian-app').keys()].sort(), ['bytes', 'keyring', 'rivian-api', 'tokio']);
  assert.throws(() => closure(parseLock(desktop), 'missing'), /exactly one missing package/);
});
```

</details>

Run: `node --test scripts/tests/lock-parity.test.mjs`
Expected: FAIL with `Cannot find module` for `../lib/lock-parity.mjs`.

- [x] **Step 3: Implement lock parity**

<details>
<summary><code>scripts/lib/lock-parity.mjs</code> (62 lines)</summary>

```js
// The mobile app is a separate Cargo workspace with its own lock file. The
// crates both hosts share must resolve to identical third-party versions, so
// a reviewed desktop dependency is the same code inside the Android app.

export function parseLock(text) {
  const packages = [];
  for (const block of text.split('[[package]]').slice(1)) {
    const name = block.match(/^name = "([^"\n]+)"/m)?.[1];
    const version = block.match(/^version = "([^"\n]+)"/m)?.[1];
    if (!name || !version) throw new Error('Unreadable Cargo lock package entry.');
    const list = block.match(/^dependencies = \[([\s\S]*?)\]/m)?.[1] ?? '';
    const dependencies = [...list.matchAll(/"([^"\n]+)"/g)].map(match => {
      const [dependency, dependencyVersion] = match[1].split(' ');
      return { name: dependency, version: dependencyVersion };
    });
    packages.push({ name, version, dependencies });
  }
  return packages;
}

/** Every package reachable from `root`, as a map of name -> sorted versions. */
export function closure(packages, root) {
  const byName = new Map();
  for (const entry of packages) byName.set(entry.name, [...(byName.get(entry.name) ?? []), entry]);
  const start = byName.get(root);
  if (!start || start.length !== 1) throw new Error(`Cannot find exactly one ${root} package in the lock.`);
  const seen = new Set();
  const queue = [start[0]];
  while (queue.length) {
    const entry = queue.pop();
    const key = `${entry.name}@${entry.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const dependency of entry.dependencies) {
      const candidates = byName.get(dependency.name) ?? [];
      const found = dependency.version ? candidates.find(candidate => candidate.version === dependency.version) : candidates[0];
      if (!found || (!dependency.version && candidates.length !== 1)) throw new Error(`Unresolved lock dependency ${dependency.name} of ${entry.name}.`);
      queue.push(found);
    }
  }
  const versions = new Map();
  for (const key of seen) {
    const [name, version] = [key.slice(0, key.lastIndexOf('@')), key.slice(key.lastIndexOf('@') + 1)];
    versions.set(name, [...(versions.get(name) ?? []), version].sort());
  }
  versions.delete(root);
  return versions;
}

/** Differences between the two locks for everything the shared crate links. */
export function sharedMismatches(desktopLock, mobileLock, root = 'rivian-app') {
  const desktop = closure(parseLock(desktopLock), root);
  const mobile = closure(parseLock(mobileLock), root);
  const mismatches = [];
  for (const [name, versions] of [...desktop].sort(([left], [right]) => left.localeCompare(right))) {
    const other = mobile.get(name);
    // Target-specific packages (for example a desktop credential store) may be
    // absent from the other closure; a present package must match exactly.
    if (other && other.join(',') !== versions.join(',')) mismatches.push({ name, desktop: versions, mobile: other });
  }
  return mismatches;
}
```

</details>

<details>
<summary><code>scripts/check-mobile-lock.mjs</code> (23 lines)</summary>

```js
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { main, root } from './lib/process.mjs';
import { sharedMismatches } from './lib/lock-parity.mjs';

main(() => {
  const mismatches = sharedMismatches(
    readFileSync(path.join(root, 'Cargo.lock'), 'utf8'),
    readFileSync(path.join(root, 'mobile/Cargo.lock'), 'utf8'),
  );
  if (mismatches.length) {
    const rows = mismatches.map(row => `  ${row.name}: desktop ${row.desktop.join(', ')} / mobile ${row.mobile.join(', ')}`);
    const single = mismatches.filter(row => row.desktop.length === 1 && row.mobile.length === 1);
    const down = single.map(row => `  cargo update --manifest-path mobile/Cargo.toml -p ${row.name} --precise ${row.desktop[0]}`);
    const up = single.map(row => `  cargo update -p ${row.name} --precise ${row.mobile[0]}`);
    throw new Error([
      'Shared dependencies differ between Cargo.lock and mobile/Cargo.lock:', ...rows,
      'Prefer pinning the mobile lock to the reviewed desktop versions:', ...down,
      'If the mobile dependency tree requires the newer version, raise the desktop lock instead and rerun node scripts/verify.mjs:', ...up,
    ].join('\n'));
  }
  console.log('Shared dependency versions match in Cargo.lock and mobile/Cargo.lock.');
});
```

</details>

Run: `node --test scripts/tests/lock-parity.test.mjs`
Expected: `pass 1`, `fail 0`.

- [x] **Step 4: Scaffold the mobile workspace**

<details>
<summary><code>mobile/Cargo.toml</code> (35 lines)</summary>

```toml
[package]
name = "rivian-mobile"
version = "0.2.0"
edition = "2024"
publish = false
license = "GPL-3.0-only"
description = "Tauri host that links the native My Rivian Data core into a mobile app"

[lib]
name = "rivian_mobile"
crate-type = ["staticlib", "cdylib", "rlib"]

[build-dependencies]
tauri-build = { version = "2.8", features = [] }

[dependencies]
rivian-app = { path = "../crates/rivian-app" }
serde_json = "1.0"
tauri = { version = "2.13", default-features = false , features = [] }
tokio = { version = "1", features = ["sync", "time"] }

[target.'cfg(target_os = "android")'.dependencies]
serde = { version = "1.0", features = ["derive"] }
tauri = { version = "2.13", default-features = false, features = ["wry", "compression"] }

[dev-dependencies]
tauri = { version = "2.13", default-features = false, features = ["test"] }

# A separate workspace and lock file: the desktop lock, SBOMs and notices stay unchanged.
[workspace]

[profile.release]
lto = false
codegen-units = 1
strip = true
```

</details>

<details>
<summary><code>mobile/build.rs</code> (13 lines)</summary>

```rust
// The fixed command set is shared with the crate so the access-control
// manifest, the handler list and the capability file cannot drift apart.
include!("src/command_names.rs");

fn main() {
    println!("cargo:rerun-if-changed=src/command_names.rs");
    println!("cargo:rerun-if-env-changed=RIVIAN_SOURCE_REVISION");
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
```

</details>

<details>
<summary><code>mobile/src/command_names.rs</code> (24 lines)</summary>

```rust
/// Every command the bundled interface may invoke. Nothing else is registered.
pub const COMMANDS: &[&str] = &[
    "about",
    "local_session",
    "end_session",
    "close_app",
    "catalog",
    "vehicles",
    "account",
    "account_vault",
    "account_remember",
    "account_login",
    "account_otp",
    "account_resend",
    "account_logout",
    "validate",
    "execute",
    "admit_document",
    "prepare_command",
    "execute_command",
    "telemetry_snapshot",
    "telemetry_start",
    "telemetry_stop",
];
```

</details>

<details>
<summary><code>mobile/tauri.conf.json</code> (21 lines)</summary>

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "My Rivian Data",
  "identifier": "org.myriviandata.app",
  "build": {
    "frontendDist": "../ui/dist"
  },
  "app": {
    "withGlobalTauri": false,
    "windows": [
      { "label": "main", "title": "My Rivian Data" }
    ],
    "security": {
      "csp": "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' ipc: http://ipc.localhost; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      "capabilities": ["main"]
    }
  },
  "bundle": {
    "android": { "minSdkVersion": 24 }
  }
}
```

</details>

<details>
<summary><code>mobile/capabilities/main.json</code> (32 lines)</summary>

```json
{
  "$schema": "../gen/schemas/mobile-schema.json",
  "identifier": "main",
  "description": "The bundled interface may invoke only the fixed application commands. No remote origin, plugin or core API is granted.",
  "local": true,
  "windows": [
    "main"
  ],
  "permissions": [
    "allow-about",
    "allow-local-session",
    "allow-end-session",
    "allow-close-app",
    "allow-catalog",
    "allow-vehicles",
    "allow-account",
    "allow-account-vault",
    "allow-account-remember",
    "allow-account-login",
    "allow-account-otp",
    "allow-account-resend",
    "allow-account-logout",
    "allow-validate",
    "allow-execute",
    "allow-admit-document",
    "allow-prepare-command",
    "allow-execute-command",
    "allow-telemetry-snapshot",
    "allow-telemetry-start",
    "allow-telemetry-stop"
  ]
}
```

</details>

<details>
<summary><code>mobile/.gitignore</code> (5 lines)</summary>

```text
# Build outputs and generated files of the mobile workspace.
/target/
/node_modules/
/gen/schemas/
/permissions/autogenerated/
```

</details>

<details>
<summary><code>mobile/package.json</code> (13 lines)</summary>

```json
{
  "name": "my-rivian-data-mobile",
  "private": true,
  "version": "0.2.0",
  "description": "Build tooling for the My Rivian Data mobile host. Nothing here ships in the app.",
  "engines": {
    "node": ">=24"
  },
  "devDependencies": {
    "@tauri-apps/cli": "2.13.1"
  },
  "license": "GPL-3.0-only"
}
```

</details>

```bash
npm install --prefix mobile
(cd mobile && node node_modules/@tauri-apps/cli/tauri.js icon ../ui/public/favicon.svg)
(cd mobile/icons && rm -rf ios *.icns *.ico Square*.png StoreLogo.png 32x32.png 64x64.png 128x128.png 128x128@2x.png)
```

Expected: `mobile/package-lock.json` exists, `node mobile/node_modules/@tauri-apps/cli/tauri.js --version` prints `tauri-cli 2.13.1`, and `mobile/icons/` contains only `icon.png`.

- [x] **Step 5: Seed the mobile lock from the desktop lock and align the two**

```bash
cp Cargo.lock mobile/Cargo.lock
mkdir -p mobile/src && printf '' > mobile/src/lib.rs
cargo metadata --manifest-path mobile/Cargo.toml --format-version 1 > /dev/null
node scripts/check-mobile-lock.mjs
```

Expected on the 2027-01-01 locks: the check fails and lists `hyper-util`, `toml_datetime` and `toml_parser`, because the Tauri dependency tree requires newer versions. Raise the desktop lock with the commands the check prints:

```bash
cargo update -p hyper-util --precise 0.1.23
cargo update -p toml_datetime --precise 1.1.3+spec-1.1.0
cargo update -p toml_parser --precise 1.1.7+spec-1.1.0
node scripts/check-mobile-lock.mjs
```

Expected: `Shared dependency versions match in Cargo.lock and mobile/Cargo.lock.` If the locks have moved since this plan was written, follow the commands the check prints instead of the three above.

- [x] **Step 6: Write the failing notices test, then the generator**

<details>
<summary><code>scripts/tests/android-notices.test.mjs</code> (39 lines)</summary>

```js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collect, declaredLicense, lockedRegistryPackages, noticesIndex } from '../lib/android-notices.mjs';

const lock = (entries) => entries.map(([name, version]) =>
  `[[package]]\nname = "${name}"\nversion = "${version}"\n${name.startsWith('rivian-') ? '' : 'source = "registry+https://github.com/rust-lang/crates.io-index"\n'}`).join('\n');

test('notices list every locked registry package and never invent a license', () => {
  const packages = lockedRegistryPackages(lock([['rivian-app', '0.2.0'], ['zeroize', '1.9.2'], ['aes', '0.8.4']]));
  assert.deepEqual(packages, [{ name: 'aes', version: '0.8.4' }, { name: 'zeroize', version: '1.9.2' }]);
  assert.equal(declaredLicense('[package]\nname = "a"\nlicense = "MIT OR Apache-2.0"\n\n[dependencies.b]\nlicense = "wrong"\n'), 'MIT OR Apache-2.0');
  assert.equal(declaredLicense('[package]\nname = "a"\nlicense-file = "LICENSE"\n'), 'See license file');
  assert.equal(declaredLicense('[package]\nname = "a"\n'), 'Not declared');
  const index = noticesIndex([{ name: 'aes', version: '0.8.4', license: 'MIT OR Apache-2.0', files: 2 }, { name: 'ndk', version: '0.9.0', license: 'MIT OR Apache-2.0', files: 0 }]);
  assert.match(index, /\| aes \| 0\.8\.4 \| MIT OR Apache-2\.0 \| \[files\]\(dependency-licenses\/aes-0\.8\.4\/\) \|/);
  assert.match(index, /\| ndk \| 0\.9\.0 \| MIT OR Apache-2\.0 \| none published in the archive \|/);
});

test('checking notices never writes and reports license files that are not checked in', () => {
  const work = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-notices-test-'));
  try {
    const registry = path.join(work, 'registry'), licenseRoot = path.join(work, 'licenses');
    mkdirSync(path.join(registry, 'aes-0.8.4'), { recursive: true });
    mkdirSync(licenseRoot);
    writeFileSync(path.join(registry, 'aes-0.8.4/Cargo.toml'), '[package]\nname = "aes"\nlicense = "MIT OR Apache-2.0"\n');
    writeFileSync(path.join(registry, 'aes-0.8.4/LICENSE-MIT'), 'synthetic license text\n');
    writeFileSync(path.join(registry, 'aes-0.8.4/README.md'), 'not a notice file\n');
    const lockText = lock([['aes', '0.8.4']]);
    assert.throws(() => collect({ lockText, registry, licenseRoot, write: false }), /aes-0\.8\.4 are not checked in/);
    assert.deepEqual(readdirSync(licenseRoot), []);
    assert.deepEqual(collect({ lockText, registry, licenseRoot }), [{ name: 'aes', version: '0.8.4', license: 'MIT OR Apache-2.0', files: 1 }]);
    assert.deepEqual(readdirSync(path.join(licenseRoot, 'aes-0.8.4')), ['LICENSE-MIT']);
    assert.deepEqual(collect({ lockText, registry, licenseRoot, write: false }), [{ name: 'aes', version: '0.8.4', license: 'MIT OR Apache-2.0', files: 1 }]);
    assert.throws(() => collect({ lockText: lock([['zeroize', '1.9.2']]), registry, licenseRoot }), /Missing registry source for zeroize 1\.9\.2/);
  } finally { rmSync(work, { recursive: true, force: true }); }
});
```

</details>

Run: `node --test scripts/tests/android-notices.test.mjs`
Expected: FAIL with `Cannot find module` for `../lib/android-notices.mjs`.

<details>
<summary><code>scripts/lib/android-notices.mjs</code> (78 lines)</summary>

```js
// Third-party notices for the mobile lock. License names come from each
// published crate manifest and license texts from the published archive;
// nothing is invented when a crate ships no license file.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REGISTRY = 'registry+https://github.com/rust-lang/crates.io-index';
const NOTICE_FILE = /^(licen[cs]e|copying|copyright|notice|authors|unlicense|patents)/i;

export function lockedRegistryPackages(lockText) {
  const packages = [];
  for (const block of lockText.split('[[package]]').slice(1)) {
    const field = key => block.match(new RegExp(`^${key} = "([^"\\n]+)"`, 'm'))?.[1];
    const name = field('name'), version = field('version'), source = field('source');
    if (!source) continue; // Project crates are covered by the repository license.
    if (source !== REGISTRY) throw new Error(`Unsupported Cargo source for ${name}.`);
    packages.push({ name, version });
  }
  return packages.sort((left, right) => left.name.localeCompare(right.name) || left.version.localeCompare(right.version));
}

export function registrySourceDirectory(cargoHome = process.env.CARGO_HOME ?? path.join(os.homedir(), '.cargo')) {
  const base = path.join(cargoHome, 'registry/src');
  const index = existsSync(base) ? readdirSync(base).find(name => name.startsWith('index.crates.io-')) : undefined;
  if (!index) throw new Error('Cargo registry sources are missing. Run: cargo fetch --manifest-path mobile/Cargo.toml --locked');
  return path.join(base, index);
}

export function declaredLicense(manifestText) {
  const packageTable = manifestText.split(/^\[(?!package\])/m)[0];
  return packageTable.match(/^license = "([^"\n]+)"/m)?.[1]
    ?? (packageTable.match(/^license-file = "([^"\n]+)"/m) ? 'See license file' : 'Not declared');
}

/**
 * Retain a crate's published notice files once; returns how many are kept.
 * With `write` false nothing is copied: a package whose notice files are not
 * checked in yet is reported instead.
 */
export function retainNotices(sourceDirectory, destination, write = true) {
  if (!existsSync(destination)) {
    const files = readdirSync(sourceDirectory, { withFileTypes: true }).filter(entry => entry.isFile() && NOTICE_FILE.test(entry.name));
    if (files.length === 0) return 0;
    if (!write) throw new Error(`Notice files for ${path.basename(destination)} are not checked in. Run: node scripts/android-notices.mjs`);
    mkdirSync(destination, { recursive: true });
    for (const file of files) cpSync(path.join(sourceDirectory, file.name), path.join(destination, file.name));
  }
  return readdirSync(destination).length;
}

export function noticesIndex(rows) {
  return [
    '# Third-party notices for the Android app', '',
    'This index covers every registry package in `mobile/Cargo.lock`, including',
    'target-specific, optional and build dependencies. It is deliberately broader',
    'than the code linked into one APK. License names are the terms each package',
    'declares in its published manifest. License, copyright and notice files are',
    'retained verbatim from the published archives under `dependency-licenses/`;',
    'a package that publishes no such file is marked and nothing is invented for it.',
    'Interface (npm) packages are listed in [the desktop notices](THIRD-PARTY-NOTICES.md).',
    'Project source uses the repository GNU GPLv3 license (`GPL-3.0-only`).', '',
    '| Component | Version | Declared license | Included notices |',
    '| --- | --- | --- | --- |',
    ...rows.map(row => `| ${row.name} | ${row.version} | ${row.license} | ${row.files > 0 ? `[files](dependency-licenses/${row.name}-${row.version}/)` : 'none published in the archive'} |`),
    '',
  ].join('\n');
}

export function collect({ lockText, registry, licenseRoot, write = true }) {
  return lockedRegistryPackages(lockText).map(({ name, version }) => {
    const source = path.join(registry, `${name}-${version}`);
    if (!existsSync(source)) throw new Error(`Missing registry source for ${name} ${version}. Run: cargo fetch --manifest-path mobile/Cargo.toml --locked`);
    return { name, version,
      license: declaredLicense(readFileSync(path.join(source, 'Cargo.toml'), 'utf8')),
      files: retainNotices(source, path.join(licenseRoot, `${name}-${version}`), write) };
  });
}
```

</details>

<details>
<summary><code>scripts/android-notices.mjs</code> (28 lines)</summary>

```js
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { main, root } from './lib/process.mjs';
import { collect, noticesIndex, registrySourceDirectory } from './lib/android-notices.mjs';

// node scripts/android-notices.mjs          regenerate the index and retain new notice files
// node scripts/android-notices.mjs --check  fail when the checked-in index is out of date
main(() => {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--check')) throw new Error('Usage: node scripts/android-notices.mjs [--check]');
  const target = path.join(root, 'docs/ANDROID-THIRD-PARTY-NOTICES.md');
  const check = args.includes('--check');
  const index = noticesIndex(collect({
    lockText: readFileSync(path.join(root, 'mobile/Cargo.lock'), 'utf8'),
    registry: registrySourceDirectory(),
    licenseRoot: path.join(root, 'docs/dependency-licenses'),
    write: !check, // Checking never changes the tree.
  }));
  if (check) {
    let current = '';
    try { current = readFileSync(target, 'utf8'); } catch { /* Reported below. */ }
    if (current !== index) throw new Error('docs/ANDROID-THIRD-PARTY-NOTICES.md is out of date. Run: node scripts/android-notices.mjs');
    console.log('Android third-party notices match mobile/Cargo.lock.');
    return;
  }
  writeFileSync(target, index);
  console.log(`Wrote ${path.relative(root, target)}.`);
});
```

</details>

```bash
node --test scripts/tests/android-notices.test.mjs
cargo fetch --manifest-path mobile/Cargo.toml --locked
node scripts/android-notices.mjs
node scripts/android-notices.mjs --check
```

Expected: `pass 2`; `Wrote docs/ANDROID-THIRD-PARTY-NOTICES.md.`; `Android third-party notices match mobile/Cargo.lock.` About 200 new directories appear under `docs/dependency-licenses/`; packages that publish no license file are marked `none published in the archive`.

In `docs/THIRD-PARTY-NOTICES.md`, add the rows for the three raised desktop packages in alphabetical position:

<details>
<summary><code>docs/THIRD-PARTY-NOTICES.md rows</code> (3 lines)</summary>

```markdown
| hyper-util | 0.1.23 | MIT | [files](dependency-licenses/hyper-util-0.1.23/) |
| toml_datetime | 1.1.3+spec-1.1.0 | MIT OR Apache-2.0 | [files](dependency-licenses/toml_datetime-1.1.3+spec-1.1.0/) |
| toml_parser | 1.1.7+spec-1.1.0 | MIT OR Apache-2.0 | [files](dependency-licenses/toml_parser-1.1.7+spec-1.1.0/) |
```

</details>

- [x] **Step 7: Write the failing command tests**

Replace the empty `mobile/src/lib.rs` with only the module wiring:

```rust
#![forbid(unsafe_code)]

mod command_names;
#[cfg(test)]
mod tests;
```

<details>
<summary><code>mobile/src/tests.rs</code> (222 lines)</summary>

```rust
use crate::{COMMANDS, Service, configure, install};
use serde_json::{Value, json};
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder};
use tauri::webview::InvokeRequest;
use tauri::{App, WebviewWindow, WebviewWindowBuilder};

fn start(service: Service) -> (App<MockRuntime>, WebviewWindow<MockRuntime>) {
    // The real configuration and capability file, so access control is enforced.
    let app = configure(mock_builder())
        .build(tauri::generate_context!())
        .unwrap();
    install(app.handle(), service);
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    (app, window)
}

/// The origin Tauri serves the bundled interface from on this platform.
const LOCAL_ORIGIN: &str = if cfg!(any(windows, target_os = "android")) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};

fn call(
    window: &WebviewWindow<MockRuntime>,
    command: &str,
    body: Option<Value>,
) -> Result<Value, Value> {
    call_from(window, LOCAL_ORIGIN, command, body)
}

fn call_from(
    window: &WebviewWindow<MockRuntime>,
    origin: &str,
    command: &str,
    body: Option<Value>,
) -> Result<Value, Value> {
    get_ipc_response(
        window,
        InvokeRequest {
            cmd: command.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: origin.parse().unwrap(),
            body: InvokeBody::Json(match body {
                Some(body) => json!({ "body": body }),
                None => json!({}),
            }),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        },
    )
    .map(|reply| reply.deserialize::<Value>().unwrap())
}

#[test]
fn every_listed_command_is_registered_and_capability_matches_the_list() {
    let (_app, window) = start(Service::demo());
    for command in COMMANDS {
        let reply = call(&window, command, Some(json!({})));
        let text = reply
            .as_ref()
            .map_or_else(Value::to_string, Value::to_string);
        assert!(
            !text.contains("not allowed") && !text.contains("not found"),
            "{command} is not registered or not granted: {text}"
        );
    }
    let unknown = call(&window, "read_token", None).unwrap_err().to_string();
    assert!(unknown.contains("not allowed"), "{unknown}");
    // Only the bundled interface may invoke commands; any other origin is refused.
    for origin in [
        "https://rivian.com",
        "https://example.invalid",
        "http://127.0.0.1:43127",
    ] {
        let refused = call_from(&window, origin, "catalog", None)
            .unwrap_err()
            .to_string();
        assert!(refused.contains("not allowed"), "{origin}: {refused}");
    }

    let capability: Value =
        serde_json::from_str(include_str!("../capabilities/main.json")).unwrap();
    let granted: Vec<String> = capability["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|permission| permission.as_str().unwrap().to_owned())
        .collect();
    let expected: Vec<String> = COMMANDS
        .iter()
        .map(|command| format!("allow-{}", command.replace('_', "-")))
        .collect();
    assert_eq!(granted, expected);
    assert_eq!(capability["windows"], json!(["main"]));
    assert_eq!(capability["local"], true);
    assert!(capability.get("remote").is_none());
}

#[test]
fn commands_need_a_local_session_and_sample_mode_never_signs_in() {
    let (_app, window) = start(Service::demo());
    let refused = call(&window, "catalog", None).unwrap_err();
    assert_eq!(refused["status"], 401);
    assert_eq!(refused["code"], "session_required");

    let session = call(&window, "local_session", None).unwrap();
    assert_eq!(session["mode"], "demo");
    // A reload recovers the same open session instead of replacing it.
    assert_eq!(
        call(&window, "local_session", None).unwrap()["mode"],
        "demo"
    );
    assert_eq!(
        call(&window, "catalog", None)
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        10
    );
    let vehicles = call(&window, "vehicles", None).unwrap();
    let vehicle = vehicles[0]["id"].as_str().unwrap();
    let state = call(
        &window,
        "execute",
        Some(json!({"operation_id": "vehicle-state", "variables": {"vehicle_id": vehicle}})),
    )
    .unwrap();
    assert_eq!(state["mode"], "demo");
    assert_eq!(state["data"]["synthetic"], true);

    let login = call(
        &window,
        "account_login",
        Some(json!({"email": "owner@example.com", "password": "not-a-real-password", "remember": true})),
    )
    .unwrap_err();
    assert_eq!(
        (login["status"].as_u64(), login["code"].as_str()),
        (Some(400), Some("demo_mode"))
    );
    for command in ["account", "account_vault", "telemetry_snapshot"] {
        assert_eq!(
            call(&window, command, None).unwrap_err()["code"],
            "demo_mode"
        );
    }
}

#[test]
fn bodies_are_strict_and_ending_a_session_revokes_earlier_access() {
    let (_app, window) = start(Service::demo());
    call(&window, "local_session", None).unwrap();
    let unknown_field = call(
        &window,
        "validate",
        Some(json!({"operation_id": "vehicle-state", "variables": {}, "url": "https://example.invalid"})),
    )
    .unwrap_err();
    assert_eq!(unknown_field["code"], "invalid_request");
    assert_eq!(
        call(&window, "end_session", Some(json!({"force": true}))).unwrap_err()["code"],
        "invalid_request"
    );

    let ended = call(&window, "end_session", Some(json!({}))).unwrap();
    assert_eq!(
        ended,
        json!({"state": "ended", "remembered_session_removed": true})
    );
    assert_eq!(
        call(&window, "vehicles", None).unwrap_err()["code"],
        "session_required"
    );
    // The owner may open a fresh local session without restarting the app.
    assert_eq!(
        call(&window, "local_session", None).unwrap()["mode"],
        "demo"
    );
    assert!(call(&window, "vehicles", None).is_ok());
}

#[test]
fn live_mode_starts_signed_out_and_refuses_unconfirmed_changes() {
    let (_app, window) = start(Service::live_session_only());
    assert_eq!(
        call(&window, "local_session", None).unwrap()["mode"],
        "live"
    );
    assert_eq!(
        call(&window, "account", None).unwrap()["state"],
        "signed_out"
    );
    assert_eq!(
        call(&window, "catalog", None)
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        244
    );
    let bad = call(
        &window,
        "account_login",
        Some(json!({"email": "nope", "password": "x"})),
    )
    .unwrap_err();
    assert_eq!(bad["code"], "invalid_credentials");
    let rename = json!({"operation_id": "rename-vehicle", "variables": {"vehicle_id": "vehicle-1", "name": "Adventure truck"}});
    assert_eq!(
        call(&window, "execute", Some(rename)).unwrap_err()["code"],
        "confirmation_required"
    );
    let about = call(&window, "about", None).unwrap();
    assert_eq!(about["license"], "GPL-3.0-only");
    assert_eq!(about["version"], env!("CARGO_PKG_VERSION"));
}
```

</details>

Run: `node scripts/build.mjs --ui-only && cargo test --manifest-path mobile/Cargo.toml`
Expected: FAIL to compile: `unresolved imports` of `COMMANDS`, `Service`, `configure`, `install`.

- [x] **Step 8: Implement the commands, the host and the Android bridge**

<details>
<summary><code>mobile/src/commands.rs</code> (228 lines)</summary>

```rust
//! The fixed in-process command set. Each command maps to one desktop route and
//! delegates to the shared application service; no command takes a URL, a
//! document to forward, a file path or a token.

use crate::Service;
use rivian_app::requests::{self, parse};
use rivian_app::{Admission, ServiceError};
use serde_json::{Value, json};
use tauri::{AppHandle, Runtime, State};

/// Serializes session opening so two interface starts cannot replace each other.
#[derive(Default)]
pub struct Opening(tokio::sync::Mutex<()>);

/// Check expiry, record use and capture account authority before any work,
/// as the desktop boundary does before it reads a request body.
fn admit(service: &Service) -> Result<Admission, ServiceError> {
    service.authorize(|_| Ok(()))?;
    service.admit()
}

/// Build facts and the third-party notice summary. Needs no session.
#[tauri::command]
pub fn about() -> Value {
    json!({
        "version": env!("CARGO_PKG_VERSION"),
        "source_revision": option_env!("RIVIAN_SOURCE_REVISION").unwrap_or("unknown"),
        "license": "GPL-3.0-only",
        "notices": include_str!("../../docs/ANDROID-THIRD-PARTY-NOTICES.md"),
    })
}

/// Recover the open local session after an interface reload, or open a new one.
#[tauri::command]
pub async fn local_session(
    service: State<'_, Service>,
    opening: State<'_, Opening>,
) -> Result<Value, ServiceError> {
    let _serialized = opening.0.lock().await;
    let info = match service.authorize(|_| Ok(())) {
        Ok((info, ())) => info,
        Err(_) => {
            let opened = service.open_session(())?;
            let info = opened.info;
            opened.restore_remembered().await;
            info
        }
    };
    Ok(json!({"mode": info.mode.as_str(), "expires_in_seconds": info.expires_in_seconds}))
}

#[tauri::command]
pub async fn end_session(service: State<'_, Service>, body: Value) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    parse::<requests::EmptyRequest>(body)?;
    service.end_session(admission).await
}

/// Clear native memory, keep an earlier remembered sign-in, then leave the app.
#[tauri::command]
pub async fn close_app<R: Runtime>(
    app: AppHandle<R>,
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    parse::<requests::EmptyRequest>(body)?;
    service.close_session(admission)?;
    #[cfg(target_os = "android")]
    {
        use tauri::Manager;
        app.state::<crate::shell::Shell<R>>()
            .close_app()
            .map_err(|_| ServiceError::internal())?;
    }
    let _ = &app;
    Ok(json!({"state": "stopping"}))
}

#[tauri::command]
pub async fn catalog(service: State<'_, Service>) -> Result<Value, ServiceError> {
    service.catalog(admit(&service)?)
}

#[tauri::command]
pub async fn vehicles(service: State<'_, Service>) -> Result<Value, ServiceError> {
    service.vehicles(admit(&service)?).await
}

#[tauri::command]
pub async fn account(service: State<'_, Service>) -> Result<Value, ServiceError> {
    service.account(admit(&service)?).await
}

#[tauri::command]
pub async fn account_vault(service: State<'_, Service>) -> Result<Value, ServiceError> {
    service.vault(admit(&service)?).await
}

#[tauri::command]
pub async fn account_remember(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::RememberRequest = parse(body)?;
    service.remember(admission, body.remember).await
}

#[tauri::command]
pub async fn account_login(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::LoginRequest = parse(body)?;
    service
        .login(admission, &body.email, &body.password, body.remember)
        .await
}

#[tauri::command]
pub async fn account_otp(service: State<'_, Service>, body: Value) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::OtpRequest = parse(body)?;
    service.verify_otp(admission, &body.code).await
}

#[tauri::command]
pub async fn account_resend(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    parse::<requests::EmptyRequest>(body)?;
    service.resend_otp(admission).await
}

#[tauri::command]
pub async fn account_logout(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    parse::<requests::EmptyRequest>(body)?;
    service.disconnect(admission).await
}

#[tauri::command]
pub async fn validate(service: State<'_, Service>, body: Value) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::OperationRequest = parse(body)?;
    service.validate(admission, &body.operation_id, &body.variables)
}

#[tauri::command]
pub async fn execute(service: State<'_, Service>, body: Value) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::OperationRequest = parse(body)?;
    service
        .execute(admission, &body.operation_id, &body.variables)
        .await
}

#[tauri::command]
pub async fn admit_document(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::DocumentRequest = parse(body)?;
    service.admit_document(
        admission,
        &body.endpoint,
        &body.operation_name,
        &body.document,
        &body.variables,
    )
}

#[tauri::command]
pub async fn prepare_command(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::OperationRequest = parse(body)?;
    service
        .prepare_command(admission, &body.operation_id, &body.variables)
        .await
}

#[tauri::command]
pub async fn execute_command(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::ConfirmationRequest = parse(body)?;
    service
        .execute_command(admission, &body.confirmation_id)
        .await
}

#[tauri::command]
pub async fn telemetry_snapshot(service: State<'_, Service>) -> Result<Value, ServiceError> {
    service.telemetry_snapshot(admit(&service)?).await
}

#[tauri::command]
pub async fn telemetry_start(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::TelemetryRequest = parse(body)?;
    service.telemetry_start(admission, &body.vehicle_id).await
}

#[tauri::command]
pub async fn telemetry_stop(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    parse::<requests::EmptyRequest>(body)?;
    service.telemetry_stop(admission).await
}
```

</details>

<details>
<summary><code>mobile/src/shell.rs</code> (47 lines)</summary>

```rust
//! Bridge to the Kotlin `ShellPlugin` in the app's own package. It reports how
//! the app was launched and closes the app; it exposes nothing to the interface.

use rivian_app::Mode;
use serde::Deserialize;
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{Manager, Runtime};

const PACKAGE: &str = "org.myriviandata.app";

pub struct Shell<R: Runtime>(PluginHandle<R>);

#[derive(Deserialize)]
struct LaunchMode {
    mode: String,
}

impl<R: Runtime> Shell<R> {
    /// Read once at startup. An unknown answer stops the app instead of guessing.
    pub fn launch_mode(&self) -> Result<Mode, &'static str> {
        let reply: LaunchMode = self
            .0
            .run_mobile_plugin("launchMode", ())
            .map_err(|_| "The launch mode is unavailable.")?;
        match reply.mode.as_str() {
            "live" => Ok(Mode::Live),
            "demo" => Ok(Mode::Demo),
            _ => Err("The launch mode is not supported."),
        }
    }

    pub fn close_app(&self) -> Result<(), &'static str> {
        self.0
            .run_mobile_plugin::<()>("closeApp", ())
            .map_err(|_| "The app could not be closed.")
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("shell")
        .setup(|app, api| {
            let handle = api.register_android_plugin(PACKAGE, "ShellPlugin")?;
            app.manage(Shell(handle));
            Ok(())
        })
        .build()
}
```

</details>

Replace `mobile/src/lib.rs` with:

<details>
<summary><code>mobile/src/lib.rs</code> (89 lines)</summary>

```rust
#![forbid(unsafe_code)]

//! Mobile host. The native core is linked into the app and reached through
//! in-process commands; there is no HTTP listener on the phone.

mod command_names;
mod commands;
#[cfg(target_os = "android")]
mod shell;
#[cfg(test)]
mod tests;

use rivian_app::AppService;
use std::time::Duration;
use tauri::{AppHandle, Manager, Runtime};

pub use command_names::COMMANDS;

/// The in-process host keeps no transport secrets with the local session.
pub type Service = AppService<()>;

/// Register the fixed command set and lifecycle hooks on any runtime.
pub fn configure<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder
        .manage(commands::Opening::default())
        .on_window_event(|window, event| {
            // Live updates are foreground-only: leaving the app stops the stream.
            #[cfg(mobile)]
            if matches!(event, tauri::WindowEvent::Suspended) {
                let service = window.state::<Service>().inner().clone();
                tauri::async_runtime::spawn(async move { service.suspend_telemetry().await });
            }
            let _ = (window, event);
        })
        .invoke_handler(tauri::generate_handler![
            commands::about,
            commands::local_session,
            commands::end_session,
            commands::close_app,
            commands::catalog,
            commands::vehicles,
            commands::account,
            commands::account_vault,
            commands::account_remember,
            commands::account_login,
            commands::account_otp,
            commands::account_resend,
            commands::account_logout,
            commands::validate,
            commands::execute,
            commands::admit_document,
            commands::prepare_command,
            commands::execute_command,
            commands::telemetry_snapshot,
            commands::telemetry_start,
            commands::telemetry_stop,
        ])
}

/// Hand the launch-fixed service to the commands and release native
/// credentials on expiry even when the interface stops asking.
pub fn install<R: Runtime>(app: &AppHandle<R>, service: Service) {
    app.manage(service.clone());
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(30));
        loop {
            interval.tick().await;
            service.expire_sessions();
        }
    });
}

#[cfg(target_os = "android")]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    configure(tauri::Builder::default())
        .plugin(shell::init())
        .setup(|app| {
            // The launcher entry chose the mode before this process had an interface.
            let service = match app.state::<shell::Shell<tauri::Wry>>().launch_mode()? {
                rivian_app::Mode::Demo => Service::demo(),
                rivian_app::Mode::Live => Service::live(),
            };
            install(app.handle(), service);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("My Rivian Data could not start");
}
```

</details>

- [x] **Step 9: Add the host verification script and run it**

<details>
<summary><code>scripts/android-verify.mjs</code> (16 lines)</summary>

```js
import { main, run } from './lib/process.mjs';

// Host-side checks for the mobile app. They need no Android SDK. On Linux the
// Tauri crates need WebKitGTK headers: sudo apt-get install libwebkit2gtk-4.1-dev
main(() => {
  // The mobile host embeds ui/dist at compile time, so build it first.
  run(process.execPath, ['scripts/build.mjs', '--ui-only']);
  run('cargo', ['fmt', '--manifest-path', 'mobile/Cargo.toml', '--', '--check']);
  run('cargo', ['clippy', '--manifest-path', 'mobile/Cargo.toml', '--all-targets', '--locked', '--', '-D', 'warnings']);
  run('cargo', ['test', '--manifest-path', 'mobile/Cargo.toml', '--locked']);
  run(process.execPath, ['scripts/check-mobile-lock.mjs']);
  // The notices check reads every locked package's published manifest.
  run('cargo', ['fetch', '--manifest-path', 'mobile/Cargo.toml', '--locked']);
  run(process.execPath, ['scripts/android-notices.mjs', '--check']);
  console.log('\nMobile host checks passed on this host. APK builds and device checks are recorded in docs/STATUS.md.');
});
```

</details>

Run: `node scripts/android-verify.mjs`
Expected: `cargo test` reports `4 passed`; the run ends with `Mobile host checks passed on this host.`

- [x] **Step 10: Tie the interface route table to the native command list**

Append to `ui/tests/host.test.ts`:

<details>
<summary><code>ui/tests/host.test.ts (append)</code> (6 lines)</summary>

```ts
// ---- Native command list ----

test('the interface route table and the native command list are the same set', () => {
  const listed = [...readFileSync(new URL('../../mobile/src/command_names.rs', import.meta.url), 'utf8').matchAll(/^\s+"([a-z_]+)",$/gm)].map(match => match[1]);
  assert.deepEqual(Object.values(NATIVE_ROUTES).map(route => route.command).sort(), [...listed].sort());
});
```

</details>

Run: `npm test --prefix ui && node --test scripts/tests/*.test.mjs && node scripts/verify.mjs`
Expected: interface summary `tests 53`, `pass 53`; script tests pass; `Build and verification passed on this host.`

- [x] **Step 11: Commit**

```bash
git add mobile scripts ui/tests/host.test.ts Cargo.lock docs/ANDROID-THIRD-PARTY-NOTICES.md docs/THIRD-PARTY-NOTICES.md docs/dependency-licenses
git commit -m "Add mobile host crate with fixed commands, lock parity and notices"
```

### Task 6: Android Keystore backend for remembered sign-in

**Files:**
- Modify: `crates/rivian-api/Cargo.toml`, `crates/rivian-api/src/vault.rs`, `Cargo.lock`, `mobile/Cargo.lock`, `docs/THIRD-PARTY-NOTICES.md`, `docs/ANDROID-THIRD-PARTY-NOTICES.md`, `docs/dependency-licenses/`

**Interfaces:**
- Consumes: `android_native_keyring_store::Store::new_with_configuration(&HashMap<&str, &str>) -> Result<Arc<Store>>`, `keyring_core::Entry::{new_in_store, get_secret, set_secret, delete_credential}`, `keyring_core::Error::NoEntry`. The Tauri runtime initializes `ndk-context`, which the store uses to reach the application context.
- Produces: on Android, `Vault::native()` reads, writes and deletes one entry (service `My Rivian Data`, account `remembered-owner-session-v1`) in the named store `owner-session` (preferences file `my-rivian-data-owner-session`), and `VaultStatus.backend` is `"Android Keystore"`. Every store error maps to `StoreError::Unavailable`. Other platforms are unchanged.

The existing vault tests cover the generation, timeout and cleanup logic with the
in-memory test store on every platform. The Keystore calls themselves can only
run on a device; they are exercised by the acceptance checklist in Phase E.

- [x] **Step 1: Confirm the existing vault tests pass before the change**

Run: `cargo test -p rivian-api vault`
Expected: all vault tests pass.

- [x] **Step 2: Add the Android backend**

<details>
<summary><code>git diff -- crates/rivian-api/Cargo.toml crates/rivian-api/src/vault.rs</code> (161 lines)</summary>

```diff
diff --git a/crates/rivian-api/Cargo.toml b/crates/rivian-api/Cargo.toml
index d81e4c3..97adac8 100644
--- a/crates/rivian-api/Cargo.toml
+++ b/crates/rivian-api/Cargo.toml
@@ -29,6 +29,12 @@ keyring = { version = "3.6.3", default-features = false, features = ["windows-na
 [target.'cfg(target_os = "linux")'.dependencies]
 keyring = { version = "3.6.3", default-features = false, features = ["sync-secret-service", "crypto-rust", "vendored"] }
 
+# Android Keystore-encrypted entry in the app's private storage. keyring-core has
+# no default features, so its in-memory sample store is never compiled in.
+[target.'cfg(target_os = "android")'.dependencies]
+android-native-keyring-store = "2.0"
+keyring-core = "1.1"
+
 [dev-dependencies]
 axum = "0.8"
 tokio = { version = "1", features = ["macros", "rt-multi-thread", "net", "sync", "time"] }
diff --git a/crates/rivian-api/src/vault.rs b/crates/rivian-api/src/vault.rs
index 52f076b..17f13d7 100644
--- a/crates/rivian-api/src/vault.rs
+++ b/crates/rivian-api/src/vault.rs
@@ -41,6 +41,9 @@ pub(crate) trait SecretStore: Send + Sync {
 
 // The lock contains no secret. Holding it for the native store lifetime prevents
 // another running process from replacing or deleting the fixed credential entry.
+// Android needs no lease file: the entry is private to the installed app, and
+// the app's only other process (the restart trampoline) never opens the store.
+#[cfg_attr(target_os = "android", allow(dead_code))]
 struct NativeLease {
     file: File,
 }
@@ -49,6 +52,7 @@ impl Drop for NativeLease {
         let _ = fs2::FileExt::unlock(&self.file);
     }
 }
+#[cfg_attr(target_os = "android", allow(dead_code))]
 impl NativeLease {
     fn acquire_at(path: &Path) -> Option<Self> {
         let mut options = OpenOptions::new();
@@ -64,6 +68,7 @@ impl NativeLease {
     }
 }
 
+#[cfg_attr(target_os = "android", allow(dead_code))]
 fn native_lock_path() -> Option<PathBuf> {
     let project = directories::ProjectDirs::from("org", "MyRivianData", "MyRivianData")?;
     let directory = project.data_local_dir();
@@ -82,6 +87,12 @@ struct NativeStore {
     lease: Option<Arc<NativeLease>>,
 }
 impl NativeStore {
+    #[cfg(target_os = "android")]
+    fn new() -> Self {
+        Self { lease: None }
+    }
+
+    #[cfg(not(target_os = "android"))]
     fn new() -> Self {
         static LEASE: OnceLock<StdMutex<Weak<NativeLease>>> = OnceLock::new();
         let lease = LEASE.get_or_init(|| StdMutex::new(Weak::new()));
@@ -102,7 +113,7 @@ impl NativeStore {
         Self { lease: acquired }
     }
     fn available(&self) -> Result<(), StoreError> {
-        if self.lease.is_some() {
+        if cfg!(target_os = "android") || self.lease.is_some() {
             Ok(())
         } else {
             Err(StoreError::Unavailable)
@@ -126,6 +137,25 @@ fn native_entry() -> Result<keyring::Entry, StoreError> {
         .map_err(|_| StoreError::Unavailable)
 }
 
+/// The named store is a Keystore-encrypted preferences file private to this app.
+/// A failed open is retried on the next call; only a working store is kept.
+#[cfg(target_os = "android")]
+fn android_entry() -> Result<keyring_core::Entry, StoreError> {
+    static STORE: StdMutex<Option<Arc<keyring_core::api::CredentialStore>>> = StdMutex::new(None);
+    let mut store = STORE.lock().map_err(|_| StoreError::Unavailable)?;
+    if store.is_none() {
+        let configuration = std::collections::HashMap::from([
+            ("name", "owner-session"),
+            ("filename", "my-rivian-data-owner-session"),
+        ]);
+        let opened = android_native_keyring_store::Store::new_with_configuration(&configuration)
+            .map_err(|_| StoreError::Unavailable)?;
+        *store = Some(opened);
+    }
+    let store = store.as_ref().ok_or(StoreError::Unavailable)?;
+    keyring_core::Entry::new_in_store(store, SERVICE, ACCOUNT).map_err(|_| StoreError::Unavailable)
+}
+
 impl SecretStore for NativeStore {
     fn backend(&self) -> &'static str {
         if cfg!(target_os = "macos") {
@@ -134,6 +164,8 @@ impl SecretStore for NativeStore {
             "Windows Credential Manager"
         } else if cfg!(target_os = "linux") {
             "Linux Secret Service"
+        } else if cfg!(target_os = "android") {
+            "Android Keystore"
         } else {
             "unavailable"
         }
@@ -147,7 +179,18 @@ impl SecretStore for NativeStore {
             Err(keyring::Error::NoEntry) => Ok(None),
             Err(_) => Err(StoreError::Unavailable),
         };
-        #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
+        #[cfg(target_os = "android")]
+        return match android_entry()?.get_secret() {
+            Ok(bytes) => Ok(Some(Zeroizing::new(bytes))),
+            Err(keyring_core::Error::NoEntry) => Ok(None),
+            Err(_) => Err(StoreError::Unavailable),
+        };
+        #[cfg(not(any(
+            target_os = "macos",
+            target_os = "windows",
+            target_os = "linux",
+            target_os = "android"
+        )))]
         Err(StoreError::Unavailable)
     }
 
@@ -157,7 +200,16 @@ impl SecretStore for NativeStore {
         return native_entry()?
             .set_secret(secret)
             .map_err(|_| StoreError::Unavailable);
-        #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
+        #[cfg(target_os = "android")]
+        return android_entry()?
+            .set_secret(secret)
+            .map_err(|_| StoreError::Unavailable);
+        #[cfg(not(any(
+            target_os = "macos",
+            target_os = "windows",
+            target_os = "linux",
+            target_os = "android"
+        )))]
         {
             let _ = secret;
             Err(StoreError::Unavailable)
@@ -171,7 +223,17 @@ impl SecretStore for NativeStore {
             Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
             Err(_) => Err(StoreError::Unavailable),
         };
-        #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
+        #[cfg(target_os = "android")]
+        return match android_entry()?.delete_credential() {
+            Ok(()) | Err(keyring_core::Error::NoEntry) => Ok(()),
+            Err(_) => Err(StoreError::Unavailable),
+        };
+        #[cfg(not(any(
+            target_os = "macos",
+            target_os = "windows",
+            target_os = "linux",
+            target_os = "android"
+        )))]
         Err(StoreError::Unavailable)
     }
 }
```

</details>

- [x] **Step 3: Verify desktop behavior is unchanged**

Run: `cargo fmt --all -- --check && cargo clippy -p rivian-api --all-targets -- -D warnings && cargo test -p rivian-api`
Expected: `72 passed; 0 failed`. The desktop lock gains the Android-only packages as target-specific entries.

- [x] **Step 4: Refresh both locks and the notices**

```bash
cargo metadata --manifest-path mobile/Cargo.toml --format-version 1 > /dev/null
node scripts/check-mobile-lock.mjs
cargo fetch --manifest-path mobile/Cargo.toml --locked
node scripts/android-notices.mjs
node scripts/android-verify.mjs
```

Expected: lock parity passes; the Android index now lists `android-native-keyring-store` and `keyring-core`; the mobile checks pass.

In `docs/THIRD-PARTY-NOTICES.md`, add these rows in alphabetical position:

<details>
<summary><code>docs/THIRD-PARTY-NOTICES.md rows</code> (20 lines)</summary>

```markdown
| aho-corasick | 1.1.5 | Unlicense OR MIT | [files](dependency-licenses/aho-corasick-1.1.5/) |
| android-native-keyring-store | 2.0.0 | MIT OR Apache-2.0 | [files](dependency-licenses/android-native-keyring-store-2.0.0/) |
| cesu8 | 1.1.0 | Apache-2.0/MIT | [files](dependency-licenses/cesu8-1.1.0/) |
| jni-sys | 0.3.1 | MIT OR Apache-2.0 | [files](dependency-licenses/jni-sys-0.3.1/) |
| jni | 0.21.1 | MIT/Apache-2.0 | [files](dependency-licenses/jni-0.21.1/) |
| keyring-core | 1.1.1 | MIT OR Apache-2.0 | [files](dependency-licenses/keyring-core-1.1.1/) |
| regex-automata | 0.4.19 | MIT OR Apache-2.0 | [files](dependency-licenses/regex-automata-0.4.19/) |
| regex-syntax | 0.8.12 | MIT OR Apache-2.0 | [files](dependency-licenses/regex-syntax-0.8.12/) |
| regex | 1.13.2 | MIT OR Apache-2.0 | [files](dependency-licenses/regex-1.13.2/) |
| thiserror-impl | 1.0.69 | MIT OR Apache-2.0 | [files](dependency-licenses/thiserror-impl-1.0.69/) |
| thiserror | 1.0.69 | MIT OR Apache-2.0 | [files](dependency-licenses/thiserror-1.0.69/) |
| windows-sys | 0.45.0 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-sys-0.45.0/) |
| windows-targets | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-targets-0.42.2/) |
| windows_aarch64_gnullvm | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_aarch64_gnullvm-0.42.2/) |
| windows_aarch64_msvc | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_aarch64_msvc-0.42.2/) |
| windows_i686_gnu | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_i686_gnu-0.42.2/) |
| windows_i686_msvc | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_i686_msvc-0.42.2/) |
| windows_x86_64_gnu | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_x86_64_gnu-0.42.2/) |
| windows_x86_64_gnullvm | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_x86_64_gnullvm-0.42.2/) |
| windows_x86_64_msvc | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_x86_64_msvc-0.42.2/) |
```

</details>

- [x] **Step 5: Commit**

```bash
git add crates/rivian-api Cargo.lock mobile/Cargo.lock docs/THIRD-PARTY-NOTICES.md docs/ANDROID-THIRD-PARTY-NOTICES.md docs/dependency-licenses
git commit -m "Store an opted-in session with Android Keystore on Android"
```

### Task 7: Android project, Kotlin shell and first APK build

**Files:**
- Create by generation: `mobile/gen/android/**` (`tauri android init`)
- Create: `mobile/gen/android/app/src/main/java/org/myriviandata/app/{LaunchMode,ShellPlugin,RestartActivity}.kt`, `mobile/gen/android/app/src/main/res/xml/data_extraction_rules.xml`
- Replace: `MainActivity.kt`, `AndroidManifest.xml`, `res/values/strings.xml`, `res/values/colors.xml`, `res/values/themes.xml`, `res/values-night/themes.xml`
- Modify: `mobile/gen/android/app/build.gradle.kts`, `mobile/gen/android/app/proguard-rules.pro`
- Delete: `mobile/gen/android/app/src/main/res/xml/file_paths.xml`
- Create: `scripts/android-dev-key.mjs`, `scripts/android-build.mjs`

**Interfaces:**
- Consumes: `shell.rs` expects class `org.myriviandata.app.ShellPlugin` with commands `launchMode` and `closeApp` (Task 5). Tauri's Kotlin API: `app.tauri.plugin.Plugin(activity)`, `@TauriPlugin`, `@Command fun name(invoke: Invoke)`, `invoke.resolve(JSObject)`, `invoke.reject(String)`.
- Produces:
  - `LaunchMode.current: String?` (`"live"` or `"demo"`), fixed once in `MainActivity.onCreate` before `super.onCreate`
  - Launcher components `org.myriviandata.app.MainActivity` (live) and `org.myriviandata.app.SampleLauncher` (sample alias); these class names stay the same when the application ID has the `.dev` suffix
  - Manifest placeholders `appLabel` and `sampleLabel`; environment variable `RIVIAN_ANDROID_CHANNEL` (`development` default, or `release`)
  - `mobile/gen/android/keystore.properties` keys `storeFile`, `password`, `keyAlias` (ignored by Git)
  - `node scripts/android-dev-key.mjs`, `node scripts/android-build.mjs`; the signed APK at `mobile/gen/android/app/build/outputs/apk/universal/release/`

Prerequisites on the build machine: JDK 21 (`JAVA_HOME`), Android SDK with Platform 37, Build-Tools, Platform-Tools and Command-line Tools (`ANDROID_HOME`), an NDK (`NDK_HOME`).

- [x] **Step 1: Generate the Android project and launcher icons**

```bash
cd mobile
node node_modules/@tauri-apps/cli/tauri.js android init --ci
node node_modules/@tauri-apps/cli/tauri.js icon ../ui/public/favicon.svg
cd icons && rm -rf ios *.icns *.ico Square*.png StoreLogo.png 32x32.png 64x64.png 128x128.png 128x128@2x.png
```

Expected: `Project generated successfully!`; `mobile/gen/android/app/src/main/java/org/myriviandata/app/MainActivity.kt` exists; launcher icons are written under `mobile/gen/android/app/src/main/res/mipmap-*`.

- [x] **Step 2: Add the launch-mode record, the shell plugin and the restart trampoline**

<details>
<summary><code>mobile/gen/android/app/src/main/java/org/myriviandata/app/LaunchMode.kt</code> (28 lines)</summary>

```kotlin
package org.myriviandata.app

import android.content.Intent

/**
 * Which launcher entry started this process. Decided once, before native code
 * starts, and never changed: a running process cannot switch between Rivian
 * account access and sample data.
 */
object LaunchMode {
  const val LIVE = "live"
  const val DEMO = "demo"
  const val MAIN_ENTRY = "org.myriviandata.app.MainActivity"
  const val SAMPLE_ENTRY = "org.myriviandata.app.SampleLauncher"

  @Volatile
  var current: String? = null
    private set

  /** Only the sample launcher alias selects sample data. Extras and data are ignored. */
  fun requested(intent: Intent?): String =
    if (intent?.component?.className == SAMPLE_ENTRY) DEMO else LIVE

  @Synchronized
  fun fix(intent: Intent?) {
    if (current == null) current = requested(intent)
  }
}
```

</details>

<details>
<summary><code>mobile/gen/android/app/src/main/java/org/myriviandata/app/ShellPlugin.kt</code> (38 lines)</summary>

```kotlin
package org.myriviandata.app

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.os.Process
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

/**
 * Native shell facts for the Rust host. The Rust side calls these directly;
 * no permission grants them to the interface.
 */
@TauriPlugin
class ShellPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun launchMode(invoke: Invoke) {
    val mode = LaunchMode.current
    if (mode == null) {
      invoke.reject("The launch mode was not fixed before native startup.")
      return
    }
    invoke.resolve(JSObject().put("mode", mode))
  }

  /** Remove the task, then end the process so native memory is cleared. */
  @Command
  fun closeApp(invoke: Invoke) {
    invoke.resolve()
    activity.runOnUiThread {
      activity.finishAndRemoveTask()
      Handler(Looper.getMainLooper()).postDelayed({ Process.killProcess(Process.myPid()) }, 300)
    }
  }
}
```

</details>

<details>
<summary><code>mobile/gen/android/app/src/main/java/org/myriviandata/app/RestartActivity.kt</code> (45 lines)</summary>

```kotlin
package org.myriviandata.app

import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.os.Bundle
import android.os.Process

/**
 * Runs in its own process. It ends the app process and starts the chosen
 * launcher entry in a fresh one, so the new mode is fixed at process start.
 * Not exported: only this app can start it.
 */
class RestartActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val pid = intent.getIntExtra(PID, 0)
    val entry = intent.getStringExtra(ENTRY)
    if (pid > 0) Process.killProcess(pid)
    if (entry == LaunchMode.MAIN_ENTRY || entry == LaunchMode.SAMPLE_ENTRY) {
      startActivity(
        Intent(Intent.ACTION_MAIN)
          .addCategory(Intent.CATEGORY_LAUNCHER)
          .setComponent(ComponentName(packageName, entry))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
      )
    }
    finish()
    Process.killProcess(Process.myPid())
  }

  companion object {
    private const val PID = "pid"
    private const val ENTRY = "entry"

    fun restart(activity: Activity, mode: String) {
      activity.startActivity(
        Intent(activity, RestartActivity::class.java)
          .putExtra(PID, Process.myPid())
          .putExtra(ENTRY, if (mode == LaunchMode.DEMO) LaunchMode.SAMPLE_ENTRY else LaunchMode.MAIN_ENTRY)
      )
      activity.finishAndRemoveTask()
    }
  }
}
```

</details>

- [x] **Step 3: Replace the activity**

<details>
<summary><code>mobile/gen/android/app/src/main/java/org/myriviandata/app/MainActivity.kt</code> (48 lines)</summary>

```kotlin
package org.myriviandata.app

import android.content.Intent
import android.os.Bundle
import android.view.View
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AlertDialog
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Fix the mode before native code starts. It never changes inside this process.
    LaunchMode.fix(intent)
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    // Keep the interface clear of the status bar, navigation bar, cutout and keyboard.
    ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }

    // Back leaves the app in the background instead of destroying the interface.
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        moveTaskToBack(true)
      }
    })
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    val requested = LaunchMode.requested(intent)
    if (requested == LaunchMode.current) return
    // The other launcher entry was chosen while the app is running.
    AlertDialog.Builder(this)
      .setTitle(R.string.switch_mode_title)
      .setMessage(if (requested == LaunchMode.DEMO) R.string.switch_to_sample else R.string.switch_to_account)
      .setNegativeButton(android.R.string.cancel, null)
      .setPositiveButton(R.string.switch_mode_confirm) { _, _ -> RestartActivity.restart(this, requested) }
      .show()
  }
}
```

</details>

- [x] **Step 4: Harden the manifest and resources**

<details>
<summary><code>mobile/gen/android/app/src/main/AndroidManifest.xml</code> (49 lines)</summary>

```xml
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <!-- The native core contacts Rivian directly. No other permission is requested. -->
    <uses-permission android:name="android.permission.INTERNET" />

    <application
        android:allowBackup="false"
        android:dataExtractionRules="@xml/data_extraction_rules"
        android:fullBackupContent="false"
        android:icon="@mipmap/ic_launcher"
        android:label="${appLabel}"
        android:theme="@style/Theme.rivian_mobile"
        android:usesCleartextTraffic="${usesCleartextTraffic}"
        tools:targetApi="31">
        <activity
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode"
            android:exported="true"
            android:label="${appLabel}"
            android:launchMode="singleTask"
            android:name=".MainActivity">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <!-- Second launcher entry. Starting through it fixes sample mode for the process. -->
        <activity-alias
            android:exported="true"
            android:label="${sampleLabel}"
            android:name=".SampleLauncher"
            android:targetActivity=".MainActivity">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity-alias>

        <!-- Restarts the app into the other mode from a separate process. -->
        <activity
            android:excludeFromRecents="true"
            android:exported="false"
            android:name=".RestartActivity"
            android:noHistory="true"
            android:process=":restart"
            android:theme="@android:style/Theme.Translucent.NoTitleBar" />
    </application>
</manifest>
```

</details>

<details>
<summary><code>mobile/gen/android/app/src/main/res/xml/data_extraction_rules.xml</code> (18 lines)</summary>

```xml
<?xml version="1.0" encoding="utf-8"?>
<!-- Nothing leaves the device: no cloud backup and no device-to-device transfer. -->
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="root" />
        <exclude domain="file" />
        <exclude domain="database" />
        <exclude domain="sharedpref" />
        <exclude domain="external" />
    </cloud-backup>
    <device-transfer>
        <exclude domain="root" />
        <exclude domain="file" />
        <exclude domain="database" />
        <exclude domain="sharedpref" />
        <exclude domain="external" />
    </device-transfer>
</data-extraction-rules>
```

</details>

<details>
<summary><code>mobile/gen/android/app/src/main/res/values/strings.xml</code> (8 lines)</summary>

```xml
<resources>
    <string name="app_name">"My Rivian Data"</string>
    <string name="main_activity_title">"My Rivian Data"</string>
    <string name="switch_mode_title">"Switch modes?"</string>
    <string name="switch_to_sample">"My Rivian Data will restart with fictional sample vehicles. Your current session will close."</string>
    <string name="switch_to_account">"My Rivian Data will restart for Rivian account access. The sample session will close."</string>
    <string name="switch_mode_confirm">"Restart"</string>
</resources>
```

</details>

<details>
<summary><code>mobile/gen/android/app/src/main/res/values/colors.xml</code> (4 lines)</summary>

```xml
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="paper">#FFF5F6F1</color>
</resources>
```

</details>

Use this content for both `res/values/themes.xml` and `res/values-night/themes.xml`:

<details>
<summary><code>mobile/gen/android/app/src/main/res/values/themes.xml</code> (6 lines)</summary>

```xml
<resources>
    <!-- The interface is light-only; system bars sit on the same paper color. -->
    <style name="Theme.rivian_mobile" parent="Theme.Material3.Light.NoActionBar">
        <item name="android:windowBackground">@color/paper</item>
    </style>
</resources>
```

</details>

```bash
git rm -f --ignore-unmatch mobile/gen/android/app/src/main/res/xml/file_paths.xml
rm -f mobile/gen/android/app/src/main/res/xml/file_paths.xml
```

The manifest removes the generated `FileProvider`, the Android TV entries and any backup of app data, and adds the sample launcher alias and the restart activity.

- [x] **Step 5: Sign every build and separate the development channel**

<details>
<summary><code>mobile/gen/android/app/build.gradle.kts</code> (71 lines)</summary>

```diff
--- a/mobile/gen/android/app/build.gradle.kts
+++ b/mobile/gen/android/app/build.gradle.kts
@@ -14,6 +14,21 @@
     }
 }
 
+// Every APK is signed. Development builds use a throwaway key written by
+// scripts/android-dev-key.mjs; release candidates use the maintainer's keystore.
+val keystoreProperties = Properties().apply {
+    val propFile = rootProject.file("keystore.properties")
+    if (propFile.exists()) {
+        propFile.inputStream().use { load(it) }
+    }
+}
+
+// "development" (default) is a separate app that never replaces a release candidate.
+val channel = System.getenv("RIVIAN_ANDROID_CHANNEL") ?: "development"
+require(channel == "development" || channel == "release") {
+    "RIVIAN_ANDROID_CHANNEL must be development or release"
+}
+
 android {
     compileSdk = 37
     namespace = "org.myriviandata.app"
@@ -24,6 +39,23 @@
         targetSdk = 37
         versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
         versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
+        if (channel == "development") {
+            applicationIdSuffix = ".dev"
+        }
+        manifestPlaceholders["appLabel"] =
+            if (channel == "development") "My Rivian Data Dev" else "My Rivian Data"
+        manifestPlaceholders["sampleLabel"] =
+            if (channel == "development") "My Rivian Data Dev (Sample)" else "My Rivian Data (Sample)"
+    }
+    signingConfigs {
+        create("release") {
+            if (keystoreProperties.containsKey("storeFile")) {
+                storeFile = file(keystoreProperties.getProperty("storeFile"))
+                storePassword = keystoreProperties.getProperty("password")
+                keyAlias = keystoreProperties.getProperty("keyAlias")
+                keyPassword = keystoreProperties.getProperty("password")
+            }
+        }
     }
     buildTypes {
         getByName("debug") {
@@ -39,6 +71,7 @@
             }
         }
         getByName("release") {
+            signingConfig = signingConfigs.getByName("release")
             optimization {
                enable = true
             }
@@ -80,4 +113,14 @@
     androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
 }
 
+// There is no unsigned release path: fail before packaging without a keystore.
+val hasKeystore = keystoreProperties.containsKey("storeFile")
+tasks.matching { it.name.endsWith("Release") && (it.name.startsWith("assemble") || it.name.startsWith("bundle")) }.configureEach {
+    doFirst {
+        if (!hasKeystore) {
+            throw GradleException("keystore.properties is missing. Run node scripts/android-dev-key.mjs for a development build.")
+        }
+    }
+}
+
 apply(from = file("tauri.build.gradle.kts"))
```

</details>

Append to `mobile/gen/android/app/proguard-rules.pro`:

```text

# The Rust host loads this class by name.
-keep class org.myriviandata.app.ShellPlugin { *; }
```

- [x] **Step 6: Add the development key and build scripts**

<details>
<summary><code>scripts/android-dev-key.mjs</code> (19 lines)</summary>

```js
import { mkdtempSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { main, root, run } from './lib/process.mjs';

// A development build is signed with a key made for that build and thrown away.
// It identifies no publisher and can never update a signed release candidate.
main(() => {
  const directory = mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'my-rivian-data-dev-key-'));
  const store = path.join(directory, 'development.jks');
  const password = randomBytes(24).toString('hex');
  run('keytool', ['-genkeypair', '-keystore', store, '-storetype', 'PKCS12', '-storepass', password, '-keypass', password,
    '-alias', 'development', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '30',
    '-dname', 'CN=My Rivian Data development build (no publisher identity)'], { capture: true });
  writeFileSync(path.join(root, 'mobile/gen/android/keystore.properties'),
    `storeFile=${store.replaceAll('\\', '/')}\npassword=${password}\nkeyAlias=development\n`, { mode: 0o600 });
  console.log('Created a throwaway development signing key outside the repository.');
});
```

</details>

<details>
<summary><code>scripts/android-build.mjs</code> (31 lines)</summary>

```js
import { existsSync } from 'node:fs';
import path from 'node:path';
import { main, npm, root, run } from './lib/process.mjs';

const RUST_TARGETS = ['aarch64-linux-android', 'armv7-linux-androideabi', 'x86_64-linux-android'];
const TAURI_TARGETS = ['aarch64', 'armv7', 'x86_64'];

main(() => {
  for (const name of ['JAVA_HOME', 'ANDROID_HOME', 'NDK_HOME']) {
    if (!process.env[name]) throw new Error(`Set ${name} before building. See docs/ANDROID-DEVELOPER-GUIDE.md#prerequisites`);
  }
  // Android installs only signed packages, so there is no unsigned build path.
  if (!existsSync(path.join(root, 'mobile/gen/android/keystore.properties'))) {
    throw new Error('mobile/gen/android/keystore.properties is missing. Run node scripts/android-dev-key.mjs for a development build.');
  }
  run('rustup', ['target', 'add', ...RUST_TARGETS]);
  npm(['ci', '--prefix', 'mobile']);
  run(process.execPath, ['scripts/build.mjs', '--ui-only']);
  run(process.execPath, ['scripts/check-mobile-lock.mjs']);
  // Fails when mobile/Cargo.lock would have to change for this source.
  run('cargo', ['metadata', '--manifest-path', 'mobile/Cargo.toml', '--locked', '--format-version', '1'], { capture: true });
  const revision = run('git', ['rev-parse', 'HEAD'], { capture: true }).trim();
  run(process.execPath, [path.join(root, 'mobile/node_modules/@tauri-apps/cli/tauri.js'), 'android', 'build', '--apk', '--target', ...TAURI_TARGETS, '--ci'], {
    cwd: path.join(root, 'mobile'),
    env: { RIVIAN_SOURCE_REVISION: revision, RIVIAN_ANDROID_CHANNEL: process.env.RIVIAN_ANDROID_CHANNEL ?? 'development' },
  });
  if (run('git', ['status', '--porcelain', '--', 'mobile/Cargo.lock'], { capture: true }).trim()) {
    throw new Error('The build changed mobile/Cargo.lock. Commit the lock and rebuild.');
  }
  console.log('\nAPK built. Next: node scripts/android-package.mjs');
});
```

</details>

- [x] **Step 7: Build the first APK**

```bash
node scripts/android-dev-key.mjs
node scripts/android-build.mjs
ls mobile/gen/android/app/build/outputs/apk/universal/release/
"$ANDROID_HOME"/build-tools/*/apksigner verify --print-certs mobile/gen/android/app/build/outputs/apk/universal/release/*.apk
```

Expected: `APK built.`; exactly one `.apk` whose name does not end in `-unsigned.apk`; `apksigner` prints one `Signer #1 certificate SHA-256 digest`. Fix any Kotlin or Rust compile error reported by this first full build before continuing. If this machine has no Android SDK, commit and let the Task 8 workflow perform this step; do not mark the step done until that run is green.

- [ ] **Step 8: Install and look at it on an emulator or device**

> **Not done.** No emulator or device was available in Phase C, so the app has never been started. Task 9 begins with this check.

```bash
"$ANDROID_HOME"/platform-tools/adb install mobile/gen/android/app/build/outputs/apk/universal/release/*.apk
"$ANDROID_HOME"/platform-tools/adb shell am start -n org.myriviandata.app.dev/org.myriviandata.app.SampleLauncher
```

Expected: the app opens with the **Offline demo** notice and fictional vehicles; the launcher shows **My Rivian Data Dev** and **My Rivian Data Dev (Sample)**. Tapping the other entry shows **Switch modes?** and **Restart** opens the sign-in form.

- [x] **Step 9: Commit**

```bash
git add mobile/gen/android mobile/icons scripts/android-dev-key.mjs scripts/android-build.mjs
git status --short mobile/gen/android | grep -E "keystore.properties|\.jks" && echo "STOP: signing material is staged" || true
git commit -m "Add Android project, launcher entries, shell plugin and APK build"
```

### Task 8: Android verification workflow

**Files:**
- Create: `.github/workflows/android.yml`

**Interfaces:**
- Consumes: `scripts/android-verify.mjs`, `scripts/android-dev-key.mjs`, `scripts/android-build.mjs`; the runner's `JAVA_HOME_21_X64`, `ANDROID_HOME` and `ANDROID_NDK_LATEST_HOME`.
- Produces: the workflow **Verify My Rivian Data for Android**, extended in Phase D with packaging, the emulator smoke test and the artifact upload.

- [x] **Step 1: Add the workflow through the build step**

Create `.github/workflows/android.yml`. Phase D Task 9 appends the packaging, smoke-test and upload steps.

<details>
<summary><code>.github/workflows/android.yml</code> (38 lines)</summary>

```yaml
name: Verify My Rivian Data for Android

on:
  push:
  pull_request:
  workflow_dispatch:

permissions:
  contents: read

jobs:
  android:
    runs-on: ubuntu-24.04
    timeout-minutes: 90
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
      - name: Install pinned Rust toolchain with Android targets
        run: rustup toolchain install 1.101.0 --profile minimal --component rustfmt --component clippy --target wasm32-unknown-unknown --target aarch64-linux-android --target armv7-linux-androideabi --target x86_64-linux-android
      - name: Install WebKitGTK headers for the host-side command tests
        run: sudo apt-get update && sudo apt-get install -y libwebkit2gtk-4.1-dev
      - name: Install locked dependencies and matching WASM CLI
        run: node scripts/setup.mjs
      - name: Mobile host checks (format, lint, command tests, lock parity, notices)
        run: node scripts/android-verify.mjs
      - name: Create a throwaway signing key for this development build
        run: node scripts/android-dev-key.mjs
      - name: Build the development APK
        run: node scripts/android-build.mjs
```

</details>

- [x] **Step 2: Push and read the run**

```bash
git add .github/workflows/android.yml
git commit -m "Build and verify the Android app in CI"
git push
```

Expected: the **Verify My Rivian Data for Android** run passes through **Build the development APK**. This is the first proof of the NDK cross-compile and the Gradle and Kotlin build. Fix failures in the responsible task's files and push again. Record the run in `docs/STATUS.md` only after it is green.

---

## As built

Tasks 5 to 8 were implemented on 2027-01-02, preceded by an added Task 5a, with a
fresh subagent per task, a review after each of Tasks 5a to 7 (most needed one
or two fix rounds), and a review of the whole phase, which also covered Task 8,
followed by a fix wave and two small follow-ups. The code blocks above are the plan as first written. The committed
code supersedes them.

**One step was not done: Task 7, Step 8 (install and look at it on an emulator
or device).** No emulator or device was available. A development APK builds and
is signed in CI, but the app has never been started, so everything below that
concerns behavior on Android is unverified. Task 9 begins with the emulator.

### Task 5a (added): shared-service hardening

The Phase A and B reviews left decisions for a host that can open a second
session and be suspended. They were settled in `crates/rivian-app` before the
mobile host was written.

- `authorize` returns the `Admission` under the same lock as the session check.
  Both hosts take their admission from it.
- Suspension is a state of the service. `suspend_telemetry` marks it and stops
  the stream; `resume_telemetry` clears it and waits for an unfinished
  suspension. A stream start while the app is hidden, or one admitted before a
  suspension, answers 503 `telemetry_suspended`.
- Stream starts take turns, so one request's cleanup cannot stop a stream that
  another request started.
- `with_wall_clock_limits()` makes the one-hour idle limit, the eight-hour
  lifetime and the two-minute confirmation limit count the longer of monotonic
  and wall-clock time, because a monotonic clock can stand still while a phone
  sleeps. Only the mobile host turns it on; desktop is unchanged.
- An expired session can still be ended by its own admission. Both hosts
  authorize first, so this is reachable only by a request admitted just before
  expiry; a test pins it.
- One `release` helper returns a result after native work only if the session
  and account connection still hold. It is tested with stand-ins.
- `requests::parse` measures with a writer that stops at the limit.
- `lib.rs` was split into `telemetry.rs` and `commands.rs` as a pure move.

One timing-only difference reaches desktop: a stream start queued behind another
whose session ends while it waits now answers 401 `session_required`, where the
old timing could also give 401 `account_auth_required`. A replay of 4,881
recorded requests against the desktop host gave identical API outcomes after
each shared-crate change of this phase. The replay was run by hand; the probe
is not in the repository.

### Task 5: mobile host

- **Defect in the plan's code:** Tauri creates a configured window before the
  setup hook runs, so the page could have invoked a command before the service
  existed. The `main` window has `"create": false`; `install_and_open` creates
  it only after the service is managed. A test checks that order.
- Window events go through one channel drained by one task (`lifecycle.rs`), so
  suspend and resume reach the service in the order Android sent them.
- Every installed service counts its limits by the wall clock too.
- `connect-src` includes `'self'` (the Phase B correction), and a test pins the
  whole policy.
- The interface's route test compares each route's body flag with the Rust
  command's signature, not only the names.
- `about` needs no session, and a test asserts that the notices fit the About
  panel.
- **Added by the whole-phase review:** the WebView may only navigate within the
  bundled interface's own origin (`navigation.rs`). Without this, the developer
  view's external link would have replaced the app with a third-party page that
  Back could not leave. The link now does nothing in the mobile app.
- **Added by the whole-phase review:** the choice of sample or live service and
  the parse of the Kotlin shell's reply are ordinary functions with tests.
  Before, they compiled only for Android, and swapping the two modes would have
  failed nothing.
- The desktop lock was raised for three packages only (`hyper-util`,
  `toml_datetime`, `toml_parser`). The commands the parity check printed would
  also have changed unrelated `windows-sys` edges.
- `mobile/.gitignore` ignores `/gen/schemas/` only; the Android project under
  `gen/android` is tracked.

### Task 6: Keystore backend and the seal

The Android backend stores the opted-in session through
`android-native-keyring-store` 2.0.0 as planned. The task review then found, in
that library's source, that it discards the result of its file write. A removal
could be reported as done while the stored session survived a restart and was
restored at the next launch. The library cannot be corrected from outside
without `unsafe` code or a patched copy, so the design changed:

- **The seal.** The vault keeps a file of its own, holding a random value, in a
  private directory the host supplies. It writes and removes that file with the
  standard library and syncs it, so every failure is reported. The same value
  is stored inside the encrypted session. A stored session is restored only if
  the two match. Saving writes the seal before the store; removal removes the
  seal first and reports failure if it cannot.
- On Android the vault never runs without a seal: with no private directory the
  store is unavailable and sign-in stays memory-only. On desktop nothing
  changes, and a test pins the stored format byte for byte.
- `LiveClient::with_private_dir` and `AppService::live_in` carry the directory;
  the mobile host passes Tauri's app data directory in live mode. The sample
  entry never resolves it.
- The desktop lock gained 20 packages that only the Android target uses. None
  is linked into the desktop binary on any desktop platform.

Limits of the seal: a save whose store write never reached the disk still looks
successful and is found missing at the next launch. If Android loses the
Keystore key, sign-out works but nothing can be saved until the app's data is
cleared. A directory in the seal's place cannot be repaired inside the app.

### Task 7: Android project and Kotlin shell

- **Defect in the plan's code:** `RestartActivity.restart` called
  `finishAndRemoveTask()` and so removed the restart activity it had just
  started. The call is gone; the restart activity ends the old process and
  starts the chosen entry in a cleared task.
- The **Switch modes?** prompt is also offered when the activity is recreated
  through the other launcher entry, and only one prompt is shown at a time.
- `closeApp` finishes the activity that is current, not the first one created.
- **Signing.** `keystore.properties` carries `channel=`. Gradle and
  `scripts/android-build.mjs` both refuse a key whose channel is not the
  build's, so a release-channel build cannot be signed with the throwaway
  development key. The development-key script refuses to overwrite a file it
  did not create. Debug builds are refused in the release channel.
- Light system bars, with a visible navigation scrim for Android 7.
- Unused template resources were removed; `*.jks`, `*.keystore` and `/.kotlin`
  are ignored.

### Task 8: workflow

- The workflow also checks that exactly one APK came out and that `apksigner`
  verifies it.
- The `@tauri-apps/api` update is held back for minor and major versions only.
- The workflow's Rust version is in the toolchain pin list, so a toolchain
  bump rewrites it with the others.

### Whole-phase review and fix waves

The review found no Critical issue. Besides the two additions under Task 5, the
fix wave added tests for safeguards that could be deleted without a test
failing: a reload recovers the same session; every command with a body refuses
an unknown field; nothing but the fixed commands answers, and only in the main
window and from the bundled origin; closing the app ends the session; the rule
that reports an unknown outcome for a change that may have been sent; the
seal's sync steps and file mode. It listed `@tauri-apps/cli` and its eleven
per-platform packages in the Android notices and made the notices header say
what the index leaves out. It moved the signing rules of the two scripts into
one tested helper (`scripts/lib/android-signing.mjs`), which also refuses a key
file with more than one `channel` line. The build script now refuses unknown
arguments and an unknown channel, marks the stamped revision `-dirty` when
tracked files have uncommitted changes, and refuses such a tree in the release
channel. The development key's password no longer appears on a command line.

The fix wave was reviewed in turn and approved. A second, small wave closed
that review's minor findings: the refusal for a vehicle or resource the account
does not own is tested through a private mapping in `error.rs`; a source-text
check fails if the window is built without the navigation guard; the signing
helper refuses key files that Java's `Properties` would read differently; the
notices index keeps LF line endings on every checkout.

Two older tests that depend on timing failed once each in CI during this phase.
Neither had been changed by it, and both now assert what they asserted before:

- On Linux, `dropping_write_after_native_io_completes_removes_unaccepted_secret`
  asserted that the first poll of a vault write is pending, which nothing
  guaranteed. The test now holds the vault's gate during that poll. The
  production code is unchanged.
- On Windows, the installer lifecycle test gave a freshly compiled fixture the
  three-second deadline that only its hang case is meant to measure. The case
  that expects an exit code now allows 60 seconds for the fixture to start.

### Not covered by any automated test

- Anything in Kotlin, the manifest or Gradle, including the Gradle checks on
  the signing channel. CI has built them, in the development channel only.
- That Android's pause and resume events reach the service (the two event arms
  compile only for mobile), and that `suspend_telemetry` reaches the real
  stream stop.
- That each signed-in operation goes through `release`, the call to the
  unknown-outcome rule and the last session check in `execute_command`, the
  expiry sweep in `prepare_command`, and the stream wiring. They need a
  stand-in for the signed-in client.
- That `open_session` passes the private directory on (running it opens the
  real credential store), the lock that serializes session opening, and the
  task that sweeps expired sessions.
- That the navigation guard works in a window: the mock runtime drops the
  handler. The tests cover the guard's decision, and a source-text check
  covers that the window is built with it.
- Two of the seal's sync tests run on Linux only. They show that each sync is
  made, not that a disk obeyed it.

### Left for later phases

The index lists these under
[Carried forward from the Phase C reviews](../2027-01-01-android-app.md#carried-forward-from-the-phase-c-reviews),
together with the items from the Phase A and B tables that are still open.
They include two defects in the Phase D plan, the missing Gradle integrity pin,
notices for what Gradle adds to the APK, and the device checks.

**Verification:** recorded in [`docs/STATUS.md`](../../../STATUS.md) under
"Android host".
