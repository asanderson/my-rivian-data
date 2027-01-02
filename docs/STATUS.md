# Implementation status

Application: My Rivian Data. Updated: 2027-01-02.
Milestone: Phase I desktop implementation, preserving Rust/Axum + React/Rust-WASM.

Implemented source, automated synthetic evidence and external release acceptance
are separate. Catalog `live` means a fixed contract is admitted by the code; it
does not mean a real account or firmware has accepted it. The remaining external
gates below are not silently treated as complete.

## Implemented scope

- Default live sign-in with Rivian email/password, bounded OTP verification,
  ten-minute MFA expiry and rate-limited resend. Passwords and MFA challenges are
  never persisted, and no password replay or invented refresh-token grant is used.
- Memory-only new sign-ins with explicit remembered-session opt-in through Linux
  Secret Service, macOS Keychain or Windows Credential Manager. Fixed-entry lease,
  bounded serialized I/O, epoch-aware late-write cleanup, identity/ownership
  revalidation on restore, visible deletion failure and `--session-only` isolation.
  No plaintext or production mock-store fallback.
- Fixed-destination HTTPS transport with verified TLS, no redirects/system HTTP
  proxy, finite timeouts, bounded replies, strict envelopes and sanitized errors.
  Read renewal is limited; writes are never automatically retried.
- Versioned 234-surface known-source inventory and fixed 244-row browser catalog,
  including implemented, documented and blocked entries with provenance and
  verification metadata. There are 33 fixed reads, one explicitly confirmed
  vehicle rename and a separately controlled native stream. See [API coverage](API-COVERAGE.md).
- Native account/resource authorization, including current owned vehicles and
  fresh order/wallbox checks. Exact-document import resolves only to existing
  fixed contracts; it cannot create a proxy or grant execution.
- Native selected-vehicle WebSocket lifecycle with eleven reviewed read RVMs,
  bounded handshake/ack/heartbeat/idle waits and reconnects, epoch cancellation,
  vehicle replacement and unrequested-topic rejection before decode/retention.
- Portable bounded Parallax decoder and timestamp-aware partial merge. Missing
  physical tags remain missing, encoded zero/false is retained, source age stays
  per-field, tire pressure follows valid measurement age and stopped charging
  cannot retain apparently active power.
- Owner overview, charging, vehicle health and location; refresh and live-update
  controls; separate developer explorer with reviewed contracts and bounded JSON.
  The sole write reviews exact rename variables and consumes a native one-use
  two-minute ticket bound to the account epoch.
- Explicit offline `--demo` with fictional vehicles, fixed times, no credential
  entry, remembered-store access or Rivian traffic. Live failures never become
  sample readings.
- One-use local bootstrap, cookie plus per-instance capability on every protected
  route, CSRF and Host/Origin checks, post-body reauthorization, native epoch capture,
  cancellation, guarded assets and restrictive response headers.
- Desktop portable archives, Windows per-user installer, Intel/Apple Silicon
  macOS app/DMG and Linux DEB/RPM packaging paths. Clean-revision rebuilds, complete
  file/source/lock hashes, both SBOMs, local update/rollback tools, signed-candidate
  gates, package checks and owner acceptance helpers. Ordinary CI artifacts are
  unsigned; workflows do not publish a release.
- Android host in source: a Tauri mobile crate that exposes the shared service
  as 21 fixed in-process commands, a Kotlin shell with separate live and sample
  launcher entries, opt-in remembered sign-in through Android Keystore, and a CI
  build of a development APK signed with a throwaway key. It has never been
  started on an emulator or device, and no bundle is produced or published.
- Owner-first documentation and four embedded standalone PNG diagrams with their
  editable generation sources. Screenshots were refreshed from the October 14 automated sample/startup runs; they contain fictional data or the signed-out form.

## Verification evidence

Linux checks use the pinned Rust 1.99.0 toolchain, Node 24 and matching locked
wasm-bindgen CLI. Synthetic server fixtures and browser mocks do not contact an
owner's vehicle or establish real Rivian acceptance. Current verification results
are recorded after the final implementation run; no cross-platform result is
inferred from this host.

The final patched Linux run of `node scripts/verify.mjs` passed: 139 Rust tests
(71 native API, 37 core, 3 host confirmation, 21 HTTP security, 7 WASM),
44 UI tests, 14 delivery/measurement/release tests, strict clippy, formatting,
TypeScript and the embedded release build. Compiled native/WASM parity covered
22 demo, 46 live-validation and 25 telemetry/error fixtures, both inventories
(234 source entries / 244 catalog rows), and the enforced 64 MiB memory ceiling.

Both Chromium smoke suites passed on the native release executable. Demo checks
cover owner/developer views, vehicle switching, stale replies, reload/logout,
CSP and desktop/mobile-width layout. The live-mode suite uses fake local replies
for remembered sign-in/MFA resend, nullable readings, stream zero/age/vehicle
guards, exact document admission, confirmed rename and account/session lifecycle;
Close app also stopped the real native process. No real Rivian login was used.

The completed-session history gateway route is covered by synthetic tests only;
real-account and packaged Windows/macOS verification remain unrun for this change.

Dependency scans reported zero Rust vulnerabilities/warnings and zero npm
vulnerabilities after updating Rustls 0.23.45 to 0.23.46 for four advisories
published on October 14. No ignore exception was used. See the exact
[advisory snapshot](evidence/2026-10-14/advisory-scans.json).

The earlier untouched read-only baseline passed 51 Rust tests, 28 UI tests and
37 native/WASM parity fixtures. Its historical package/advisory measurements are
not reused as acceptance for newly added dependencies, telemetry, storage, writes
or installers.

### Shared application service refactor (2027-01-01)

The desktop host now delegates every route to the shared `rivian-app` crate. On
Linux with Rust 1.101.0 and Node 24, `node scripts/verify.mjs` passed: 160 Rust
tests (72 native API, 17 shared service, 38 core, 21 HTTP security, 5 boundary
value, 7 WASM), 44 UI tests, 20 script tests (2 skipped as Windows-only), strict
clippy, formatting, TypeScript, the embedded release build and native/WASM
parity. The unmodified HTTP security tests passed against the rewritten host,
and both Chromium smoke suites passed on the native release executable. These
are synthetic checks: no real Rivian login was used. Windows and macOS were not
run on this host, and no result for them is recorded here; the Verify workflow
runs the same script on those platforms for each pushed revision. Packaged
Windows and macOS builds and real-account checks remain unrun for this change.

The shared service also has a hook that stops the selected-vehicle stream when a
host hides the interface. No host calls it yet. Its ordering is covered by unit
tests with stand-in stream functions only; it has not been run against a real
stream or device.

### Interface transport seam (2027-01-01)

The interface can now send each local request either over loopback HTTP, as
before, or as one fixed native command when it runs inside the planned mobile
app. On Linux with Rust 1.101.0 and Node 24, `node scripts/verify.mjs` passed:
160 Rust tests, 62 UI tests (18 of them for the new transport and
host-specific wording), 21 script tests (2 skipped as Windows-only), strict
clippy, formatting, TypeScript, the embedded release build and native/WASM
parity. Both Chromium smoke suites passed on the native release executable;
their existing steps are unchanged, and they now also assert that the desktop
page does not request the bridge chunk.

No mobile host exists yet. Unit tests with a stand-in bridge cover the
native-command path (routing, argument shape, failures, cancellation, limits),
the host-specific wording and the two host checks. Nothing automated covers the
About panel, the Open a new session control, the outdated-WebView notice as
rendered, or the listener that stops live updates when the page is hidden, beyond
the desktop smoke suites checking that the first two do not appear on desktop.
None of this has run inside an Android WebView or on a device. Windows and macOS
were not run on this host, and no result for them is recorded here.

### Android host (2027-01-02)

The repository now contains an Android host: a Tauri 2 mobile crate (`mobile/`)
that links the shared `rivian-app` service and offers it to the bundled
interface as 21 fixed in-process commands, an Android project with a small
Kotlin shell (`mobile/gen/android`), an Android Keystore backend for an
opted-in remembered session, and a workflow that builds a development APK.
**The APK has been built and its signature verified in CI. The app has never
been started: nothing in this section ran on an emulator or a device, and no
real Rivian login was used.**

What ran:

- On Linux with Rust 1.101.0 and Node 24, `node scripts/verify.mjs` passed:
  209 Rust tests (89 native API, 49 shared service, 38 core, 21 HTTP
  security, 5 boundary value, 7 WASM), 64 UI tests, 38 script tests (2
  skipped as Windows-only), strict clippy, formatting, TypeScript, the embedded
  release build and native/WASM parity. Both Chromium smoke suites passed on
  the native release executable. The HTTP security and boundary-value tests
  are unmodified.
- `node scripts/android-verify.mjs` passed: formatting and strict clippy for
  the mobile crate, its 28 tests on Tauri's mock runtime with the real
  configuration and capability file, the check that both Cargo locks agree on
  every shared package, and the Android notices check.
- The Android-only Rust (the Kotlin plugin bridge, the start-up path and the
  Keystore backend) passed strict clippy for `aarch64-linux-android` with a
  stand-in C compiler. That is a type check and lint, not a build.
- A replay of 4,881 recorded requests against the desktop host gave the same
  4,825 API outcomes as the host before the Android work began; the other 56
  lines are the embedded page, which the interface phase changed. The probe
  is run by hand and is not in the repository.
- GitHub Actions, revision `e403d94`: **Verify My Rivian Data for Android**
  passed on `ubuntu-24.04` (run 53259563987). It ran the host checks above,
  cross-compiled the native library for `arm64-v8a`, `armeabi-v7a` and
  `x86_64` with NDK 30.0.16248370, built the Android project with Gradle 9.9.2
  on JDK 21, and checked that exactly one APK came out and that
  `apksigner verify` accepts it. That APK (33,452,085 bytes) was signed with
  a key generated in that run; it was not uploaded or kept.
  **Verify My Rivian Data** passed for the same revision on Linux, Windows and
  both macOS architectures (run 53259563751).

Unverified, because it needs an emulator, a device or an account:

- Starting the app at all: plugin registration, the launch-mode call made
  before any window exists, the page and its WASM module loading under the
  content security policy, both command bridges, and a refusal arriving in
  the interface through a real WebView.
- Both launcher entries, the **Switch modes?** prompt (Restart and Cancel),
  Back, **Close app**, recreation of the activity, and that the WebView stays
  on the bundled interface.
- That Android's pause and resume events reach the service and stop the
  stream, and the session and confirmation limits across device sleep.
- The Keystore-backed remembered session on any Android version: save,
  restore after a restart or an update, removal, a lost key, and the sync of
  the seal file on Android's data partition.
- That backup and device transfer exclude the app's data.
- The merged manifest of the built APK (libraries can add permissions and
  components), its debuggable and cleartext flags, and that code shrinking
  keeps the Kotlin plugin working.
- A release-channel build, a maintainer signing key, and the Gradle checks
  that refuse a key from the wrong channel or a debug build in the release
  channel. The same rules in the Node build script are tested.
- Building on macOS or Windows.
- Sign-in, readings, live updates or a rename with a real account.

Known limits:

- The Keystore library reports a failed file write as success. The vault
  therefore keeps a seal file of its own in the app's private directory and
  restores a stored session only if it matches the seal; removal removes the
  seal first. A save whose write never reached the disk still looks
  successful and is found missing at the next start. If Android loses the
  Keystore key, sign-out still works, but nothing can be saved until the
  app's data is cleared.
- The Gradle distribution and the libraries Gradle resolves are not pinned by
  checksum, and the libraries Gradle adds to the APK have no notices yet.
  This repository distributes no APK.
- The desktop notices are behind the desktop locks for a number of packages.
  That predates the Android work.
- The safeguards that no automated test covers are listed in the plan's
  [Phase C as-built record](superpowers/plans/2027-01-01-android-app/phase-c-android-host.md#as-built).

## Resource measurement scope

The implemented benchmark runner measures a fixed synthetic vehicle-state
workload in explicit demo mode. It records startup, bounded latency observations,
request counts, native backend RSS/CPU and artifact provenance when matched to a
package. It excludes browser/driver resources and battery/power. Raw reports and
summaries are produced under `artifacts/benchmarks/`.

The final packaged runtime source `752677633c37710ee9766187414a1788545c99dc` completed a 120-second, two-worker synthetic run: 122,338 requests, zero failures, p95 2.542 ms, sampled native peak RSS 5.07 MiB, and mean native CPU 14.09% of one core. Executable/archive/payload disk use was 7.41 MiB / 8.80 MiB / 18.72 MiB. Exact source/executable digests, numeric raw observations and limitations are retained in [the packaged evidence](evidence/2026-10-15/README.md).

No multi-day throughput, browser memory, battery impact or cross-platform performance is inferred. Earlier baseline runs are not used as current-build evidence.

## External release acceptance

| Gate | Current status |
| --- | --- |
| Real Rivian sign-in, OTP/resend, reads, remembered restore and telemetry | Unverified with an owner's account and vehicle; requires owner-run results |
| Vehicle/model/region/firmware and account-role matrix | Unverified; source or fixture review does not establish compatibility |
| Legitimate desktop key enrollment/BLE pairing and physical commands | Not implemented/accepted; enrollment-dependent controls remain explicitly blocked |
| Actual Windows/macOS signing, Apple notarization and signed release manifest | Workflows implemented; no successful execution with authorized signing credentials recorded |
| Clean-machine install/launch/update/rollback/uninstall | Platform checks implemented; actual supported Windows/macOS/Linux acceptance remains open |
| Independent Anthropic adversarial review and remediation/re-review | Outstanding; same-provider agents do not satisfy it |
| Durable signed public release and owner release decision | Not performed; workflows do not publish |
| Full runtime, battery and sustained multi-day throughput evidence | Not established by a short native synthetic workload |

Real-account acceptance must keep credentials and codes in the local app. The
interactive helper saves only sanitized, owner-approved model/firmware and
operation outcomes. A `blocked` or `not-tested` result is not a passing test.
The full process is in [acceptance](ACCEPTANCE.md); delivery details are in
[release](RELEASE.md).

## Phase II and other future work

An Android Tauri host exists in source and builds in CI, but it has never been
started on an emulator or device; see "Android host" above. iOS, app-store
packaging, device tests for Android and Android background collection are not
implemented. The Android host invokes the reused native Rust core and hosts no
Axum server. Persistent vehicle history, collection/retention controls, exports
and a remote auto-updater are not implemented.

The local app assumes a trusted OS/browser. Memory-only and protected storage do
not defeat a compromised OS, extension, debugger, crash dump or same-origin script.
A remote change or logout can remain unconfirmed when the network fails; local
revocation, vault deletion status and remote outcome are reported separately.
See [security boundary and review](SECURITY-REVIEW.md).
