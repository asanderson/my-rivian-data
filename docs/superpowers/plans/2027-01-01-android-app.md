# Android App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver an Android app with the same features as the desktop web app, to the extent possible, together with owner and developer documentation that includes diagrams and installation instructions.

**Architecture:** Extract the transport-neutral application logic from the Axum host into a shared `rivian-app` crate. Link it into a Tauri host in a separate `mobile/` workspace that exposes one fixed in-process command per existing local route. The React interface is the same bundle and chooses HTTP or native commands at runtime. There is no HTTP listener on the phone.

**Tech Stack:** Rust 1.101.0 (edition 2024), Tokio, Tauri 2.13, React 19 with TypeScript, Kotlin with the Android Gradle plugin, Node 24 build scripts, GitHub Actions.

**Spec:** [`docs/superpowers/specs/2027-01-01-android-app-design.md`](../specs/2027-01-01-android-app-design.md)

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

## How this plan is organized

The work is five phases. Each phase is its own plan file, produces working,
tested software on its own and can be reviewed and merged separately. Code is
given in full in collapsed blocks; expand a block to copy it.

| Phase | Plan file | Tasks | Ships |
| --- | --- | --- | --- |
| A | [Shared application core](2027-01-01-android-app/phase-a-shared-core.md) | 1–2 | Desktop app unchanged, on a shared service crate |
| B | [Interface transport seam](2027-01-01-android-app/phase-b-interface.md) | 3–4 | Same interface bundle, able to use fixed native commands |
| C | [Android host](2027-01-01-android-app/phase-c-android-host.md) | 5–8 | A development APK built in CI |
| D | [Delivery](2027-01-01-android-app/phase-d-delivery.md) | 9–10 | Checked sideload bundle, emulator smoke test, fail-closed signed candidate |
| E | [Documentation and acceptance](2027-01-01-android-app/phase-e-documentation.md) | 11–14 | Guides, diagrams, installation instructions, status ledger |

## Status

| Phase | State |
| --- | --- |
| A | **Implemented** (Tasks 1–2), reviewed after each task and as a whole. The [phase file](2027-01-01-android-app/phase-a-shared-core.md#as-built) ends with an as-built record |
| B | **Implemented** (Tasks 3–4), reviewed after each task and as a whole. The [phase file](2027-01-01-android-app/phase-b-interface.md#as-built) ends with an as-built record |
| C–E | Not started |

## Tasks

| # | Task | Depends on | Where its checks run |
| --- | --- | --- | --- |
| 1 | Shared application service crate (`rivian-app`) | — | Any desktop host |
| 2 | Desktop host delegates to the shared service | 1 | Any desktop host, Chromium |
| 3 | Native transport behind the existing request API | — | Node |
| 4 | Host-specific wording and controls | 3 | Node, Chromium |
| 5 | Mobile host crate, lock parity and notices | 1, 3 | Desktop host (Linux needs WebKitGTK headers) |
| 6 | Android Keystore backend for remembered sign-in | 5 | Desktop host; Android path first compiled in Task 7 |
| 7 | Android project, Kotlin shell and first APK build | 5, 6 | Machine with Android SDK and NDK, or CI |
| 8 | Android verification workflow | 7 | GitHub Actions |
| 9 | Delivery bundle and emulator smoke test | 7, 8 | Node; SDK and emulator; GitHub Actions |
| 10 | Signed release-candidate workflow | 9 | Node; GitHub Actions with maintainer secrets |
| 11 | Android diagrams | — | Python with Pillow |
| 12 | Android owner guide with installation instructions | 9, 11 | Review against a real bundle |
| 13 | Developer, architecture, security, release and acceptance documentation | 9, 10, 11 | Review |
| 14 | Acceptance run and status ledger | all | All of the above; physical device and owner account where available |

Phases A and B are independent of each other. Task 11 can be done at any time.

## File map

| Area | New | Modified |
| --- | --- | --- |
| Shared core | `crates/rivian-app/**` | `Cargo.toml`, `Cargo.lock`, `crates/rivian-host/**` |
| Credential store | — | `crates/rivian-api/Cargo.toml`, `crates/rivian-api/src/vault.rs` |
| Interface | `ui/src/host.ts`, `ui/src/AboutPanel.tsx`, `ui/tests/host.test.ts` | `ui/src/api.ts`, `ui/src/main.tsx`, `ui/src/OwnerView.tsx`, `ui/src/useTelemetry.ts`, `ui/package.json`, `ui/package-lock.json` |
| Android host | `mobile/**` | — |
| Scripts | `scripts/android-*.mjs`, `scripts/check-mobile-lock.mjs`, `scripts/sign-android-manifest.mjs`, `scripts/lib/{lock-parity,android-notices,android-delivery,gpg}.mjs`, four test files | `scripts/build.mjs`, `scripts/lib/process.mjs`, `scripts/sign-release-manifest.mjs` |
| CI | `.github/workflows/android.yml`, `.github/workflows/android-release.yml` | `.github/dependabot.yml` |
| Documentation | `docs/ANDROID-OWNER-GUIDE.md`, `docs/ANDROID-DEVELOPER-GUIDE.md`, `docs/ANDROID-THIRD-PARTY-NOTICES.md`, `docs/diagrams/android.py`, four PNGs, license directories | `README.md`, `docs/OWNER-GUIDE.md`, `docs/DEVELOPER-GUIDE.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY-REVIEW.md`, `docs/RELEASE.md`, `docs/ACCEPTANCE.md`, `docs/STATUS.md`, `docs/THIRD-PARTY-NOTICES.md`, `docs/diagrams/**` |

## What was verified while writing this plan

On 2027-01-01 the code in Phases A, B and the host-side parts of C, D and E was
written and run in a scratch copy of revision `6cd95be` (Linux x86_64, Rust
1.101.0, Node 24.24). Phase A has since been implemented (see Status), and its
review changed the shared service, so the Phase A figures below are the plan's
first version. The other phases are not committed; the plan files reproduce them.

| Evidence | Result |
| --- | --- |
| `rivian-app` unit tests; clippy with warnings denied | 14 passed; clean |
| Existing `crates/rivian-host/tests/security.rs`, unmodified, against the rewritten host | 21 passed |
| `node scripts/verify.mjs` (format, release build, clippy, 152 Rust tests, type check, interface tests, delivery tests, native/WASM parity) | passed |
| Both Chromium smoke suites against the rewritten desktop host and updated interface | passed |
| Interface tests (44 existing, 9 new) and type check | 53 passed |
| Mobile command tests on Tauri's mock runtime with the real configuration and capability file | 4 passed; foreign origins refused |
| Lock parity after the seeding recipe | passed |
| Notices generator on the real mobile lock | 502 packages indexed |
| Script tests, including manifest signing with a throwaway GPG key | 26 passed, 2 skipped (Windows-only) |
| `node scripts/android-verify.mjs` (interface build, format, clippy, mobile tests, lock parity, notices check) | passed |
| Android-only Rust (plugin bridge, pause event, Keystore store calls) in isolation: `cargo check --target aarch64-linux-android` | passed |
| `tauri android init` and `tauri icon` with Tauri CLI 2.13.1 | produced the project files the plan edits |
| Diagram generator | eight PNGs rendered; new ones inspected |

**Not verified, because the Android SDK and NDK could not be downloaded in that
environment:** the full Android cross-compile (`ring` needs the NDK C compiler),
the Gradle build, all Kotlin code, the packaging and smoke scripts end to end,
both workflows, and anything on a device or with a real account. Tasks 7 and 8
are where these are first proven; expect to fix compile errors there.

## Review focus

- The desktop HTTP boundary must be byte-for-byte equivalent: same statuses, codes and ordering of checks. The unmodified security tests are the gate.
- A later local session must never release work admitted by an earlier one, and a newer account epoch must never be affected by an older request.
- The command list, handler list, capability file and interface route table must stay identical; tests fail when they diverge.
- Sample mode must be unreachable from account, stream and command operations, and unreachable by any request at runtime.
- Any Keystore failure must report the store as unavailable and leave memory-only sign-in working.
- Nothing may be claimed in documentation before the corresponding run exists.

## Carried forward from the Phase A reviews

Settle each item in the task named, before writing that task's code.

| Item | Where |
| --- | --- |
| `AppService::authorize` and `admit` take the session lock separately. This is harmless on desktop, which opens one session per process. For a host that can open a second session, return the `Admission` from `authorize` under the same lock | Task 5, first step |
| The cleanup after a suspended stream start calls `TelemetryService::stop` unconditionally and could stop a newer request's stream. Tie the stop to the stream that request started | Task 5 |
| A stream start admitted after a suspension is accepted, so foreground-only then rests on the interface's own check. Decide whether the native service should know that it is suspended | Task 5 |
| The one-hour idle and eight-hour lifetime limits use `std::time::Instant`. Confirm how it advances while an Android device sleeps, and decide what the limits mean there | Task 5 |
| `end_session` and `close_session` match the session ID only, not expiry. Both hosts authorize first, so this is unreachable today; decide the semantics | Task 5 |
| The signed-in half of the service has no test at any level: results released after I/O, epoch-bound confirmations, the `command_outcome_unknown` mapping, the 403 row of the upstream mapping and the stream wiring. The live browser suite answers those routes in the browser. Add a fake-gateway seam in `rivian-api`, or one "release after I/O" helper tested with stand-ins | Task 5 or 6 |
| No test fails if `suspend_telemetry` stops calling `TelemetryService::stop` | With the seam above; until then, the device acceptance row for live updates |
| The shared messages for `session_required` and `demo_mode` use desktop wording ("Launch the application again", "Restart without --demo"). Desktop needs them unchanged; give Android its own | Done in Task 4 (`nativeMessage` in `ui/src/host.ts`) |
| `crates/rivian-app/src/lib.rs` is about 840 lines. Move the telemetry and command operations into modules when those parts are next edited | Task 5 |
| `requests::parse` serializes the whole value to measure it; a counting writer would stop at the limit | Task 5 |
| A differential HTTP probe found the old and new desktop hosts identical. A trimmed version would make a permanent golden-transcript test for "desktop behavior must not change" | Any phase |
| Cargo prints `unused workspace dependency serde-wasm-bindgen`; it was there before this work | Housekeeping |

## Carried forward from the Phase B reviews

Settle each item in the task named, before writing that task's code.

| Item | Where |
| --- | --- |
| **Plan defect, corrected in the Phase C file:** the planned Android content security policy had `connect-src ipc: http://ipc.localhost`, without `'self'`. The interface fetches its WASM module from the bundled assets, so that policy left every owner view reading "Vehicle information is unavailable". The policy is now `connect-src 'self' ipc: http://ipc.localhost`. Tauri passes `connect-src` through unchanged, so nothing else repairs it. Keep both bridge sources: ordinary commands use `postMessage`, larger replies are fetched from `http://ipc.localhost` | Task 5 |
| The emulator smoke test would have passed with the WASM module blocked, because the page still shows the sample vehicle's name and the session controls. Assert a reading, or that "Vehicle information is unavailable" is absent | Task 9 |
| Step 10 compares the interface's route table with the Rust command list by name only. Compare each route's with-body flag too, derived from the Rust source (a command with a `body: Value` parameter has a body). They match 21 of 21 as planned | Task 5, Step 10 |
| A real Tauri rejection must arrive as a plain `{ status, code, message }` object. The planned mock-runtime tests assert status and code; the first delivery through a real WebView is in Task 7 | Tasks 5 and 7 |
| Reloading the page must make `local_session` open a fresh session. `local_session` waits for the remembered sign-in to be restored, and the interface allows 45 seconds | Tasks 5 and 9 |
| The About panel accepts notices of at most 262,144 characters and shows nothing if any field is over its limit. Assert the notices' size in Rust, and keep `about` usable without a local session, because the panel does not handle a session error | Task 5 |
| The `demo_mode` wording names the launcher entries **My Rivian Data** and **My Rivian Data (Sample)**; the manifest labels must match | Tasks 7 and 12 |
| Emulator smoke test and device checklist: the Open a new session button, an About panel step, and the live-update stop, including a paused-but-visible activity (Tauri's `Suspended` is `onPause`; the interface listens for `visibilitychange`) | Tasks 9 and 13 |
| Print the emulator image's WebView version first (`adb shell dumpsys webviewupdate`). If it is older than 116 the smoke test stops at the update notice | Task 9 |
| The About panel reuses developer styling; its text is 10 to 12 px at phone width | Task 7, Step 8 |
| Strings that ignore the host and can show in the mobile app: the session panel's "until you disconnect or stop it", "Relaunch the app" in `AccountView.tsx` and `operations.ts`, and the developer view's "local service", "Rebuild the WASM assets and relaunch", "HTTP {status}", "POST /api/…", "Local host" and "Session and CSRF credentials" | Task 7, Step 8 (owner views); Task 13 (developer view) |
| `AccountView.tsx` shows any error from starting over verbatim, so an expired session can say "Choose Open a new session" where no such button is on screen | Task 7, Step 8 |
| Dependabot's `/ui` entry can raise `@tauri-apps/api` on its own, while Tauri's tooling expects it to match the `tauri` crate's minor version. Ignore it there, or group it with the crate | Task 5 or 8 |
| The interface's native path runs in Chromium with a stand-in bridge and a static server for `ui/dist`, with no host binary and no Android SDK. A third Chromium suite built that way would cover the button conditions, the About panel, the WebView notice, the visibility listener, empty page storage and zero HTTP requests | Task 9, or earlier |
| The generic reply for a bridge module that fails to load has no unit test (it needs module mocking) | Task 9 |
| Present before this work: the npm section of `docs/THIRD-PARTY-NOTICES.md` is behind `ui/package-lock.json` for many packages. A lock-against-notices check in `scripts/verify.mjs` would stop the drift | Housekeeping |

## Self-review

- **Spec coverage.** Shared crate: Tasks 1–2. Interface seam and host wording: Tasks 3–4. Fixed commands, capability and lifecycle: Task 5. Keystore backend: Task 6. Launcher entries, restart, manifest hardening, signing and channels: Task 7. CI: Tasks 8–10. Bundle contents and checks: Task 9. Signed candidate: Task 10. Diagrams: Task 11. Installation instructions and owner guide: Task 12. Developer, boundary, release and acceptance documents: Task 13. Honest status: Task 14.
- **Known gap, stated in the spec.** The Keystore round trip cannot be exercised without a signed-in account, so it is a device acceptance row, not an automated test.
- **Names.** `AppService`, `Admission`, `ServiceError`, `requests::*`, `COMMANDS`, `NATIVE_ROUTES`, `LaunchMode`, `ShellPlugin`, the 21 command names, the channel and secret names and the bundle file names are used consistently across the phase files.

## Execution

Two ways to carry this out:

1. **Subagent-driven (recommended):** a fresh subagent per task with review between tasks, using superpowers:subagent-driven-development.
2. **Inline:** execute tasks in one session with checkpoints, using superpowers:executing-plans.

Phases A and B are done. Phase C comes next and starts with the items carried
forward above.
