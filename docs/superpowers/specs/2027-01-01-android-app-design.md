# Android app design

Status: design of 2027-01-01. Phases A to C of the implementation plan are
implemented, and nothing has yet run on an Android emulator or device; see the
plan's status table and
[Changes made during implementation](#changes-made-during-implementation). The
diagrams are planned-design drawings and say so in their headers.

This design answers the owner's request for a plan to produce an Android app with
the same features as the existing web app, to the extent possible, with
documentation that includes diagrams and installation instructions. It follows
`AGENTS.md`: mobile links the native core into Tauri and is not designed around
an Axum server; demo mode stays explicit; native Rust keeps application authority.

The implementation plan is
[`docs/superpowers/plans/2027-01-01-android-app.md`](../plans/2027-01-01-android-app.md).

## Outcome

An installable Android app, **My Rivian Data**, that shows the same owner views
(Overview, Charging, Vehicle health, Location), the same live updates, the same
optional remembered sign-in and the same separate developer explorer as the
desktop web app. The interface is the same React bundle. Account authority, fixed
operations, telemetry and confirmations are the same Rust crates, linked into the
app and reached through in-process commands. There is no HTTP listener on the phone.

The work also delivers owner and developer documentation for Android, four
diagrams in the repository's existing style, and step-by-step installation
instructions for a sideloaded APK.

## Owner decisions

These were chosen by the owner on 2027-01-01 before the design was written.

| Question | Decision |
| --- | --- |
| How does the Android host get the account, epoch, confirmation and telemetry logic that lives in `rivian-host` today? | Extract a shared, transport-neutral crate used by both the Axum host and the Tauri host |
| How is sample (demo) mode opened without a `--demo` launch flag? | A separate launcher entry starts the process in demo mode; switching modes restarts the app |
| How is the app delivered? | Sideloaded APK: a development APK from CI, and a manual, fail-closed signed-candidate workflow. Nothing is published |

## Design decisions made in this document

Each is a recommendation the owner can change before implementation starts.

| Topic | Decision | Reason |
| --- | --- | --- |
| Shared crate | `crates/rivian-app`, a member of the existing workspace | One copy of session lifetime, admission, confirmations, telemetry orchestration and error mapping |
| Android project location | Top-level `mobile/`, its own Cargo workspace and lock file | `scripts/verify.mjs` runs `cargo clippy/test --workspace`; a Tauri crate in the root workspace would force WebKitGTK onto every desktop build and add about 400 packages to the desktop lock, SBOMs and notices |
| Lock alignment | `scripts/check-mobile-lock.mjs` fails when a dependency of the shared crates resolves to different versions in the two locks | A reviewed desktop dependency must be the same code inside the Android app |
| Framework version | Tauri 2.13.x (stable). Tauri 3 is alpha | Verified on crates.io on 2027-01-01 |
| Command shape | One fixed Tauri command per existing local route, each taking the same JSON body, with the same strict request types | The interface keeps one code path; nothing generic is exposed |
| Application ID | `org.myriviandata.app`; development builds use `org.myriviandata.app.dev` | Android IDs cannot contain hyphens; a development build never replaces or shares data with a signed candidate |
| Android versions | Android 7.0 (API 24) or newer; Android System WebView 116 or newer | Tauri's default floor; the interface uses `AbortSignal.any` and WebAssembly |
| CPU architectures | One universal APK with `arm64-v8a`, `armeabi-v7a` and `x86_64` | One file to download; `x86_64` covers emulators |
| Remembered sign-in | Android Keystore through `android-native-keyring-store` 2.0, inside the existing `rivian-api` vault module | Keeps every credential-store backend in one reviewed module with no mock or plaintext fallback |
| Live updates | Foreground only. Leaving the app stops the stream. No foreground service, notification or background collection | Matches the desktop scope: no background collectors |
| Local session limits | Same one-hour idle and eight-hour absolute limits. After expiry or End session the owner chooses **Open a new session** | Same release of native credentials as desktop without requiring an app restart |
| Publication | No store listing, tag, release or upload | Same stance as the desktop workflows |

## Approaches considered

1. **Shared crate used by both hosts (chosen).** Desktop code changes once, as a
   refactor pinned by the existing 21 HTTP security tests. Both hosts then run the
   same authority logic.
2. **Duplicate the handler logic as Tauri commands.** No desktop change now, but
   two copies of security-sensitive logic that must be kept identical by hand.
3. **Run the Axum host inside the app and point a WebView at it.** Least new code,
   but `AGENTS.md` forbids designing mobile around an Axum server, and a loopback
   listener on a phone is reachable by other installed apps.
4. **Native Kotlin interface.** A second interface to design, test and keep in
   parity with the React views; it would not be "the same features" for long.

## Architecture

![Planned system context: interface, native core, Android Keystore and Rivian](2027-01-01-android-app-design/android-system-context.png)

| Unit | Responsibility | Depends on |
| --- | --- | --- |
| `crates/rivian-core` | Unchanged. Catalog, validation, normalization, Parallax decoding | — |
| `crates/rivian-api` | Unchanged transport. Gains one Android credential-store backend | `rivian-core` |
| `crates/rivian-app` (new) | `AppService`: launch-fixed mode, local-session lifetime, admission (local session + account epoch), every operation, one-use confirmations, telemetry orchestration, sanitized `ServiceError`, strict request types | `rivian-api`, `rivian-core` |
| `crates/rivian-host` | Becomes the desktop HTTP boundary only: loopback, Host/Origin, bootstrap, cookie, capability, CSRF, headers, static assets. Each route delegates to `AppService` | `rivian-app` |
| `mobile/` (new) | Tauri host: 21 fixed commands that delegate to `AppService`, a capability file that grants only those commands to the bundled interface, lifecycle hooks | `rivian-app`, Tauri |
| `mobile/gen/android` (new) | Android project: manifest, Kotlin shell (launch mode, close, restart), signing configuration | Gradle, Tauri Android runtime |
| `ui/` | Same views. `api.ts` chooses HTTP (desktop) or fixed native commands (Android) at runtime; wording and a few controls adapt to the host | — |

`AppService<H>` keeps host-owned data `H` with the local session and evaluates it
under the session lock. The desktop host stores its cookie, capability and CSRF
secrets there, which preserves today's single-lock check. The mobile host uses `()`.

### What the desktop boundary becomes on Android

| Desktop control | Purpose | Android equivalent |
| --- | --- | --- |
| IPv4 loopback bind, exact Host and Origin, fetch-metadata checks | Keep other web pages away from the local HTTP service | No listener exists. Tauri accepts commands only from the bundled interface; the capability is `local`, window `main`, with no remote origin |
| One-use launch fragment, HttpOnly cookie, tab capability, CSRF token | Authenticate one browser tab to the local service | Not needed: there is no ambient-credential channel. The page holds no secret at all |
| One-hour idle and eight-hour absolute local session | Release native credentials | Same limits, same code |
| Account epoch captured before the body is read; rechecked before dispatch and before results are released | Reject stale or cross-account work | Same code. The epoch is captured at command entry |
| Fixed catalog, exact-document admission, one-use rename confirmation | No proxy, no unreviewed write | Same code |
| 32 KiB body limit and bounded variables | Bounded input | Same bound applied to the parsed command body; same core validation |
| Restrictive CSP | Bundled scripts only | Same directives; `connect-src` allows the app's own bundled assets (the WASM module is fetched from them) and the in-process bridge, and no network origin |
| OS credential store, opt-in only, no plaintext or mock fallback | Protected remembered sign-in | Android Keystore-encrypted entry, opt-in only, no fallback; excluded from backup and device transfer |
| `--demo` chosen at process launch | A request can never switch modes | The launcher entry fixes the mode when the process starts |

### Android-specific boundary

| Concern | Control | Residual risk or limit |
| --- | --- | --- |
| Other installed apps | Only the launcher activity and its sample alias are exported. No deep links, content providers, intent data or extras are consumed | Another app can open the app, as any launcher can |
| Backups and device transfer | `allowBackup="false"` plus explicit data-extraction exclusions | A rooted or compromised device is outside the boundary |
| Tampered or swapped APK | Android refuses an update from a different signer. Development builds use a throwaway key and a separate application ID. Bundles carry checksums and the signer certificate digest | A checksum detects changes; only a signer certificate verified through an independent channel identifies a publisher |
| Debugging | Candidates are non-debuggable release builds; WebView debugging stays off | Development builds are release builds too, but their signer is not an identified publisher |
| TLS | Same Rust transport with bundled WebPKI roots; user-installed device certificates are not trusted | A VPN or captive portal can still block access |
| Screen contents | Passwords are masked form fields | Screenshots and the recent-apps thumbnail are not blocked |
| Password managers | The sign-in form uses standard autofill hints | Android or a password manager may offer to save the password; that is separate from the app, which never saves it |
| System WebView | A version check shows an update notice instead of a broken interface | The WebView is a system component the app does not ship |

## Feature parity

| Web app feature | Android | Notes |
| --- | --- | --- |
| Sign-in, verification code, resend, use a different account | Same | Inputs go to native Rust in-process |
| Remember sign-in on this device | Same | Android Keystore instead of Secret Service, Keychain or Credential Manager |
| Vehicle selection; Overview, Charging, Vehicle health, Location; Refresh data | Same | Same React views and responsive layout |
| Live updates with per-field reporting times | Same while the app is open | Stops when the app leaves the foreground |
| Developer tools: catalog, validation, admitted reads, bounded JSON | Same | Raw response text is the serialized command reply |
| Reviewed document import | Same | |
| Rename vehicle with a one-use, two-minute confirmation | Same | |
| Disconnect account, End session, Close app | Same meanings | After End session or expiry: **Open a new session** |
| `--demo` | **My Rivian Data (Sample)** launcher entry | Fixed per process; no credentials accepted |
| `--session-only` | Not offered | Memory-only is already the default; leave Remember sign-in off |
| `--port`, `--no-open`, `--print-launch-url` | Not applicable | There is no local HTTP service or launch link |
| `--version`, `--help`, `--catalog-json` | **About and licenses** panel shows version, source revision and notices | Catalog export remains a desktop developer tool |
| Desktop installers, rollback tool, benchmark runner | Android install, update and uninstall steps | Android blocks downgrades; no Android resource measurement is claimed |
| Chromium smoke tests | Emulator smoke tests in CI | Do not establish physical-device or real-account acceptance |

## Mode, session and lifecycle

- **Mode.** The manifest declares the launcher activity and an activity alias
  labelled **My Rivian Data (Sample)**. The Kotlin shell records which entry
  started the process before native code starts. Rust reads it once and builds
  either a live or a demo `AppService`. If the owner taps the other entry while
  the app is running, the shell asks for confirmation and restarts the process.
- **Local session.** The interface calls `local_session` at start. It recovers
  the open session after an interface reload or opens a new one and attempts
  remembered restoration. Idle and absolute limits match desktop.
- **Remembered sign-in.** Unchanged rules: explicit opt-in, no password or MFA
  challenge, 30-day local retention ceiling, identity and ownership revalidated
  on restore, deletion attempted on Disconnect and End session and failures
  reported. The store is a named Keystore-protected entry private to the app.
- **Live updates.** Started and stopped by the owner as on desktop. The native
  core stops the stream when Android pauses the activity, and the interface turns
  the control off when the page becomes hidden.
- **Back and Close.** Back sends the app to the background without destroying
  the interface. **Close app** clears native memory, keeps an opted-in remembered
  session and removes the task.

![Planned data flow: open, connect, run an admitted operation, live updates](2027-01-01-android-app-design/android-data-flow.png)

## Build and delivery

![Planned build and delivery pipeline](2027-01-01-android-app-design/android-build-pipeline.png)

- One locked revision builds the WASM module, the interface bundle, the mobile
  host crate (cross-compiled with the Android NDK) and the Gradle project.
- **Development APK** (every CI run): a non-debuggable release build signed with
  a key generated in that run, application ID `org.myriviandata.app.dev`.
- **Signed candidate** (manual workflow, protected environment): requires every
  keystore and GPG secret before building, verifies the APK signature with
  `apksigner`, records the signer certificate digest and signs the checksum
  manifest. Missing secrets stop the workflow. Nothing is published.
- **Bundle contents:** the APK, a `SHA256SUMS` file covering every file, `BUILD.json`
  (revision, lock digests, tool versions, ABIs, SDK levels, signer digest),
  SPDX and CycloneDX SBOMs for the mobile lock and npm locks, third-party
  notices, the GPLv3 license, `START-HERE.txt` and the corresponding source.

## Installation instructions

These are the owner-facing steps the Android owner guide will contain.

![Planned installation and first start](2027-01-01-android-app-design/android-installation.png)

**Before you start.** Android 7.0 or newer with a current Android System WebView
(or Chrome) 116 or newer. Downloading a workflow artifact requires a GitHub account.

1. **Get the bundle.** Open the repository's **Actions** tab, choose the latest
   successful **Verify My Rivian Data for Android** run and download its artifact.
   Extract the ZIP. It contains the `.apk`, `SHA256SUMS`, `BUILD.json`, SBOMs,
   notices, the license, the source archive and `START-HERE.txt`.
2. **Check the file.** On a computer, in the extracted folder:
   `sha256sum --check SHA256SUMS` (Linux), `shasum -a 256 -c SHA256SUMS` (macOS) or
   `Get-FileHash -Algorithm SHA256 FILE.apk` (Windows PowerShell), and compare with
   `SHA256SUMS`. For a signed candidate also run
   `apksigner verify --print-certs FILE.apk` and compare the certificate SHA-256
   digest with `BUILD.json` and with the fingerprint the maintainer publishes
   through a separate trusted channel.
3. **Copy the APK to the device** (USB transfer, or download and extract on the device).
4. **Install.** Open the APK in the Files app. Android asks whether that app may
   install unknown apps: allow it, then choose **Install**. Android or Play
   Protect may warn that the developer is unknown; development builds are not
   signed by an identified publisher.
5. **Turn the permission off again:** Settings → Apps → Special app access →
   Install unknown apps.
6. **Open the app.** Tap **My Rivian Data** and sign in with your Rivian email
   and password, or tap **My Rivian Data (Sample)** for fictional vehicles.

**Update.** Install a newer APK signed with the same key. Each development build
has a new key: uninstall the earlier development build first, which also removes
its data and any remembered sign-in. There is no automatic updater.

**Remove.** Settings → Apps → My Rivian Data → Uninstall. This removes the app,
its data and the Keystore-protected session.

**Developers.** `adb install -r FILE.apk` installs over USB.

## Documentation deliverables

| Document | Audience | Content |
| --- | --- | --- |
| `docs/ANDROID-OWNER-GUIDE.md` (new) | Owners | What the app does, the installation steps above, first start, sign-in and privacy on Android, live updates, sample mode, update, removal, help table |
| `docs/ANDROID-DEVELOPER-GUIDE.md` (new) | Developers | Prerequisites, build and run on an emulator or device, project layout, command table, tests, packaging and signing |
| `README.md`, `docs/OWNER-GUIDE.md` | Owners | Short Android section and links; "not implemented" statements removed only when true |
| `docs/ARCHITECTURE.md` | Developers | Shared service, mobile host, boundary mapping, both new architecture diagrams |
| `docs/SECURITY-REVIEW.md` | Developers | Android boundary, threat rows and regression requirements |
| `docs/RELEASE.md`, `docs/ACCEPTANCE.md` | Maintainers | Android target, secrets, signing verification, device acceptance checklist |
| `docs/STATUS.md` | Everyone | What was actually run, with unrun device and live-account checks left explicit |
| `docs/diagrams/` | Everyone | `android-system-context.png`, `android-data-flow.png`, `android-build-pipeline.png`, `android-installation.png` and their generator `android.py` |

## Verification strategy

| Check | Where it runs |
| --- | --- |
| Shared service unit tests; desktop HTTP security tests unchanged; full desktop verification and Chromium smoke tests | Any desktop host (existing scripts) |
| Mobile command tests on Tauri's mock runtime with the real configuration and capability file (access control enforced, foreign origins refused) | Linux, macOS or Windows host. Linux needs `libwebkit2gtk-4.1-dev` |
| Interface transport tests; route-to-command consistency; lock parity; delivery tests | Node |
| Android cross-compilation, Gradle build, APK signature check | CI runner or a developer machine with the Android SDK and NDK |
| Emulator smoke tests: both launcher entries, mode restart, sample views, session end and reopen, Close app, package flags | CI emulator |
| Installation, update, uninstall, real sign-in, live updates, remembered sign-in through Android Keystore, backup exclusion | Physical device and the owner's account; recorded in `docs/STATUS.md` |

The Keystore-protected store is written only after a real sign-in, so its round
trip cannot be automated without an account. It is a device acceptance row.

### Feasibility evidence gathered while writing this design

Run on 2027-01-01 in a scratch copy of revision `6cd95be` (Linux x86_64, Rust
1.101.0, Node 24). None of this code was committed at the time; it is reproduced
in the plan. Phase A has since been implemented from the plan; the plan index
records its status and what review changed.

- `rivian-app` compiles, passes clippy with warnings denied and passes 14 tests.
- `rivian-host` rewritten on `rivian-app` passes all 21 existing HTTP security
  tests without modifying them; the workspace passes 152 tests.
- The complete desktop verification script and both Chromium smoke suites pass
  on the rewritten host with the updated interface.
- The mobile crate builds on the host and passes 4 command tests through Tauri's
  mock runtime with access control enforced; the host-side Android verification
  script passes end to end.
- The interface passes type checking and 53 unit tests (44 existing, 9 new).
- Lock parity, the notices generator (502 locked packages) and the delivery and
  signing helpers pass their tests.
- The Android-only pieces (Kotlin plugin bridge, pause event, Keystore-backed
  store) pass `cargo check --target aarch64-linux-android` in isolation.
- `tauri android init` and `tauri icon` (Tauri CLI 2.13.1) generate the Android
  project and icons that the plan edits.
- The four diagrams render with the repository's generator.

Not possible in that environment: the Android SDK and NDK could not be downloaded,
so the full Android cross-compile (which needs the NDK C compiler for `ring`), the
Gradle build, the Kotlin code, the emulator tests and everything on a device remain
unverified until CI or a developer machine runs them.

## Risks

| Risk | Mitigation |
| --- | --- |
| First full NDK build exposes problems not visible on the host | The plan builds the APK in CI before any documentation claims it exists |
| The activity-alias launch component is not reported as expected on some Android versions | Emulator test asserts both entries; the shell treats an unknown launch as live and never as demo with credentials |
| Keystore-backed store misbehaves on a device (locked storage, key loss) | Any store error reports "unavailable" and leaves memory-only sign-in; covered by the device acceptance checklist, since the store is written only after a real sign-in |
| The Android system destroys and recreates the interface | `local_session` recovers the open native session; covered by an emulator test |
| Mobile lock drifts from the desktop lock | Parity check in verification; Dependabot entries for `mobile/` |
| About 500 locked packages need notices | Notices for the mobile lock are generated from the cargo registry sources and checked in |
| Tauri 3 becomes stable during the work | Stay on 2.13.x; upgrade is separate work |

## Out of scope

iOS; Google Play or F-Droid distribution; an automatic updater; background
collection, notifications or widgets; physical vehicle controls, key enrollment
and command signing; vehicle history storage; biometric prompts; any change to the
fixed operation catalog.

## Changes made during implementation

Phases A to C of the plan are implemented. The built code departs from this
design in the following ways; the plan's phase files record the details.

- **Remembered sign-in on Android.** The Keystore library reports a failed file
  write as success. The vault therefore also keeps a seal file in the app's
  private directory and restores a stored session only when the two match.
  Removal removes the seal first. Without a private directory the store is
  unavailable and sign-in stays memory-only.
- **Session limits on Android.** The idle, lifetime and confirmation limits
  also count wall-clock time, because a monotonic clock can stand still while a
  phone sleeps. Desktop limits are unchanged.
- **Live updates.** Being hidden is a state of the native service: a stream
  start while the app is hidden is refused, and starting is allowed again when
  the app returns.
- **Start order and navigation.** The window is created only after the native
  service exists, and the WebView may navigate only within the bundled
  interface.
- **Signing.** The key file names the channel it may sign. The build script and
  Gradle refuse a key from the other channel.

Nothing has run on an Android emulator or device yet, so the emulator and
device rows under Verification strategy are still open.
