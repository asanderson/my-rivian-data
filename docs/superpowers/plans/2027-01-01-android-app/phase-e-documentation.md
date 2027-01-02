# Android App Phase E: Documentation and Acceptance

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Document the Android app for owners and developers, with four diagrams and step-by-step installation instructions, and record exactly what was and was not verified.

**Architecture:** Diagrams use the repository's Pillow generator and are checked in with their source. Owner documentation stays owner-focused; build, boundary and release details go to the developer documents. Statements that the Android app exists are added only after the CI build is green, and every unrun check stays explicit in `docs/STATUS.md`.

**Tech Stack:** Rust 1.101.0 (edition 2024), Tokio, Tauri 2.13, React 19 with TypeScript, Kotlin with the Android Gradle plugin, Node 24 build scripts, GitHub Actions.

**Spec:** [`docs/superpowers/specs/2027-01-01-android-app-design.md`](../../specs/2027-01-01-android-app-design.md) · **Index:** [`2027-01-01-android-app.md`](../2027-01-01-android-app.md)

> **Before Tasks 12 to 14:** read [Carried forward from the Phase C reviews](../2027-01-01-android-app.md#carried-forward-from-the-phase-c-reviews) in the index, and the open rows of the two tables above it. They list what the owner help, the security document and the device checklist have to cover, including the seal that guards the remembered session.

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


Requires Phases C and D. Do not start Task 12 before the **Verify My Rivian Data
for Android** workflow has produced a development bundle.

**Verified on 2027-01-01** in the scratch copy: the diagram generator below
renders all four PNGs without overlap, and the existing four diagrams re-render
unchanged apart from the updated Android note on the system context.

## File structure

| File | Responsibility |
| --- | --- |
| `docs/diagrams/android.py` | Generator for the four Android diagrams |
| `docs/diagrams/android-*.png` | Rendered diagrams embedded by the guides |
| `docs/ANDROID-OWNER-GUIDE.md` | Owner guide with installation instructions |
| `docs/ANDROID-DEVELOPER-GUIDE.md` | Build, layout, commands, signing |
| `docs/ARCHITECTURE.md`, `docs/SECURITY-REVIEW.md`, `docs/RELEASE.md`, `docs/ACCEPTANCE.md` | Android sections |
| `docs/STATUS.md` | What was actually run |

### Task 11: Android diagrams

**Files:**
- Create: `docs/diagrams/android.py`, `docs/diagrams/android-system-context.png`, `docs/diagrams/android-data-flow.png`, `docs/diagrams/android-build-pipeline.png`, `docs/diagrams/android-installation.png`
- Modify: `docs/diagrams/drawing.py`, `docs/diagrams/render.py`, `docs/diagrams/context_dataflow.py`, `docs/diagrams/README.md`, `docs/diagrams/system-context.png`
- Unchanged: `docs/superpowers/specs/2027-01-01-android-app-design/render.py`, which still renders the planned-design drawings the spec embeds.

**Interfaces:**
- Consumes: `Diagram(filename, title, subtitle, width=1200, height=1000)` with `box`, `rect`, `text`, `arrow`, `footer`, `save` from `docs/diagrams/drawing.py`.
- Produces: `Diagram(..., kicker="MY RIVIAN DATA  /  PHASE 1")`; `android.render() -> list[Path]`; four PNG files named above.

Rendering needs Python with Pillow and DejaVu Sans or Arial (see `docs/diagrams/README.md`).

- [ ] **Step 1: Let a diagram set its header line**

<details>
<summary><code>git diff -- docs/diagrams/drawing.py</code> (21 lines)</summary>

```diff
diff --git a/docs/diagrams/drawing.py b/docs/diagrams/drawing.py
index 54b5d01..92c1509 100644
--- a/docs/diagrams/drawing.py
+++ b/docs/diagrams/drawing.py
@@ -15,13 +15,14 @@ PAPER = "#f7f9f4"
 
 
 class Diagram:
-    def __init__(self, filename, title, subtitle, width=1200, height=1000):
+    def __init__(self, filename, title, subtitle, width=1200, height=1000,
+                 kicker="MY RIVIAN DATA  /  PHASE 1"):
         self.filename = filename
         self.width, self.height = width, height
         self.scale = 2
         self.image = Image.new("RGB", (width * 2, height * 2), PAPER)
         self.draw = ImageDraw.Draw(self.image)
-        self.text(40, 30, "MY RIVIAN DATA  /  PHASE 1", size=14, color=MUTED)
+        self.text(40, 30, kicker, size=14, color=MUTED)
         self.text(40, 63, title, size=32, bold=True)
         self.text(40, 111, subtitle, size=18, color=MUTED)
 
```

</details>

- [ ] **Step 2: Add the Android diagram generator**

<details>
<summary><code>docs/diagrams/android.py</code> (131 lines)</summary>

```python
"""Android app context, data flow, build and installation diagrams."""

from drawing import Diagram, GREEN, BLUE, AMBER, MUTED

KICKER = "MY RIVIAN DATA  /  PHASE 2  ·  ANDROID"


def context():
    d = Diagram("android-system-context.png", "System context · Android", "Your vehicles. Your data.  |  One installed app; direct Rivian account access.", height=1330, kicker=KICKER)
    d.box(405, 170, 390, 105, "Rivian owner", "Tap a launcher entry, connect\nand choose a vehicle.", fill=GREEN)
    d.rect(40, 325, 1120, 650, fill="#edf2e9")
    d.text(600, 347, "OWNER’S PHONE OR TABLET  ·  Android 7.0 or newer", size=17, bold=True, center=True)
    d.arrow([(405, 220), (265, 220), (265, 405)])
    d.text(120, 275, "Use the app", size=16)
    d.box(70, 405, 430, 300, "App interface · system WebView", "Same owner views as the desktop app\nOverview · Charging · Health · Location\nSeparate developer explorer + JSON\nReact + shared Rust/WASM validation\nBundled pages only; no remote content\nRivian tokens never enter the interface", fill=BLUE)
    d.box(700, 405, 430, 300, "Native core · Rust inside the app", "Same account authority as desktop\nFixed reads + live WebSocket telemetry\n11 admitted RVMs; drop unrequested\nAccount epoch + worker cancellation\nTokens: memory-only by default\nNo HTTP listener on the phone", fill=GREEN)
    d.arrow([(500, 490), (700, 490)])
    d.text(600, 443, "Fixed commands", size=15, center=True)
    d.text(600, 466, "in-process", size=14, center=True)
    d.arrow([(700, 640), (500, 640)])
    d.text(600, 593, "Vehicle", size=15, center=True)
    d.text(600, 616, "data", size=15, center=True)
    d.text(65, 735, "Only the bundled interface can invoke the 21 fixed commands.", size=18, color=MUTED)
    d.box(70, 785, 560, 165, "Optional remembered session · Android Keystore", "Only after explicit owner opt-in; no passwords.\nEncrypted with a key held by Android Keystore.\nExcluded from backup and device transfer.\nRestoration rechecks session, identity and ownership.", fill=GREEN)
    d.arrow([(730, 705), (730, 765), (530, 765), (530, 785)])
    d.box(700, 1045, 430, 165, "Rivian services", "Fixed HTTPS + WSS destinations\nSign-in, verification and session state\nAccount / vehicle reads + Parallax\nConfirmed vehicle nickname change", fill=BLUE)
    d.arrow([(820, 705), (820, 1045)])
    d.text(850, 995, "Verified TLS", size=16)
    d.arrow([(1050, 1045), (1050, 705)])
    d.box(40, 1045, 530, 165, "Two launcher entries", "My Rivian Data: Rivian account access.\nMy Rivian Data (Sample): fictional vehicles only.\nThe entry fixes the mode when the app starts.\nSample mode accepts no credentials.", fill=AMBER)
    d.footer("Unverified: real accounts and vehicles, physical devices, release signing and independent acceptance.")
    return d.save()


def dataflow():
    d = Diagram("android-data-flow.png", "Open, connect, read and receive live updates", "Native Rust owns account authority; WASM validates bounded, non-secret inputs only.", height=1890, kicker=KICKER)
    d.text(40, 162, "1  OPEN THE APP", size=16, bold=True)
    d.box(40, 205, 335, 185, "Launcher entry", "My Rivian Data, or\nMy Rivian Data (Sample).\nThe choice is made before\nany interface exists.", fill=BLUE)
    d.box(435, 205, 330, 185, "Android shell", "Fix the mode for this process.\nStart the native core.\nLoad the bundled interface.\nNo launch link or local port.", fill=GREEN)
    d.box(825, 205, 335, 185, "Native local session", "Open, or recover after reload.\nOne-hour idle limit,\neight-hour absolute limit.\nNo Rivian tokens in replies.", fill=GREEN)
    d.arrow([(375, 292), (435, 292)])
    d.arrow([(765, 292), (825, 292)])
    d.text(40, 419, "Switching launcher entries restarts the app; a running process never changes mode.", size=17)

    d.text(40, 481, "2  CONNECT YOUR RIVIAN ACCOUNT", size=16, bold=True)
    d.box(40, 525, 335, 225, "Sign-in form", "Send email / password to\nthe native core in-process.\nComplete verification if asked.\nMemory-only is the default.\nNo password is saved.", fill=BLUE)
    d.box(435, 525, 330, 225, "Native authentication", "Authenticate / verify account.\nTokens remain native.\nExplicit opt-in uses Keystore.\nRestore opted-in bundle:\nrecheck session, identity\nand owned vehicles.", fill=GREEN)
    d.box(825, 525, 335, 225, "Rivian account service", "Fixed HTTPS destinations.\nSign-in / verification / session.\nIdentity and owned vehicles.\nFailure returns a safe error.\nNo invented refresh exchange.", fill=BLUE)
    d.arrow([(375, 615), (435, 615)])
    d.arrow([(765, 615), (825, 615)])
    d.text(40, 779, "An unavailable Keystore leaves memory-only sign-in available; there is no plaintext fallback.", size=17)

    d.text(40, 839, "3  AUTHORIZE AND RUN AN ADMITTED OPERATION", size=16, bold=True)
    d.rect(40, 880, 525, 390, fill="#edf3f9")
    d.rect(635, 880, 525, 390, fill="#edf2e9")
    d.text(62, 897, "INTERFACE  /  React + Rust/WASM", size=16, bold=True)
    d.text(657, 897, "NATIVE CORE  /  Rust", size=16, bold=True)
    d.box(65, 940, 475, 180, "A  Submit a bounded request", "Owner feature or developer fixed operation.\nWASM validates non-secret inputs only.\nOne fixed command per local route.\nInterface validation grants no authority.", fill=BLUE)
    d.box(660, 940, 475, 180, "B  Reauthorize before execution", "Recheck local session + native account epoch.\nValidate fixed operation + bounded variables.\nExact documents resolve to existing local IDs.\nCheck ownership; never proxy imported queries.\n33 fixed reads / confirmed rename only.", fill=GREEN)
    d.arrow([(540, 1017), (660, 1017)])
    d.box(660, 1150, 475, 105, "C  Dispatch fixed request", "Fixed document + HTTPS route; bounded replies.\nPreserve missing values + source times.", fill=GREEN)
    d.arrow([(898, 1120), (898, 1150)])
    d.box(65, 1150, 475, 105, "D  Show the requested data", "Owner cards or developer response JSON.\nDiscard older vehicle / view results.", fill=BLUE)
    d.arrow([(660, 1202), (540, 1202)])
    d.text(40, 1294, "244 fixed catalog entries / 234 source surfaces; catalog breadth is not dispatch authority.", size=17)

    d.text(40, 1350, "4  RECEIVE LIVE UPDATES WHILE THE APP IS OPEN", size=16, bold=True)
    d.box(40, 1390, 530, 190, "Native WebSocket worker", "Fixed WSS endpoint; verified TLS.\nRequest and admit only 11 reviewed RVMs.\nDrop unrequested RVMs before retention.\nStop when the app leaves the foreground.\nNo background collection or notification.", fill=GREEN)
    d.box(630, 1390, 530, 190, "Owner readings + developer topics", "Poll native snapshots through a fixed command.\nMerge only newer source times per field.\nShow valid tire readings; missing stays unavailable.\nEach reading keeps its own reported age.\nNo personal-reading cache on disk.", fill=BLUE)
    d.arrow([(570, 1485), (630, 1485)])
    d.box(40, 1620, 1120, 155, "Disconnect, end or close", "Disconnect account / End session revokes authority, stops telemetry and attempts Keystore deletion.\nDeletion failures are reported separately; remote revocation may fail when offline.\nClose app clears native memory and preserves an opted-in remembered session.", fill=AMBER)
    d.footer("Unverified: real-account reads / telemetry / rename, physical devices, signing and independent acceptance.")
    return d.save()


def build_pipeline():
    d = Diagram("android-build-pipeline.png", "Android build and delivery", "One locked source revision produces the interface, the native core and a signed APK bundle.", height=1180, kicker=KICKER)
    d.text(40, 162, "1  SHARED SOURCES", size=16, bold=True)
    d.box(40, 205, 335, 165, "Locked dependencies", "Cargo.lock + mobile/Cargo.lock\nui and mobile npm locks\nPinned Rust, Gradle wrapper\nand Android Gradle plugin", fill=BLUE)
    d.box(435, 205, 330, 165, "Shared Rust + WASM", "rivian-core, rivian-api,\nrivian-app: same crates as\nthe desktop host.\nWASM validation module.", fill=GREEN)
    d.box(825, 205, 335, 165, "React interface bundle", "Same ui/dist as desktop.\nTransport chosen at runtime:\nHTTP on desktop,\nfixed commands on Android.", fill=BLUE)
    d.arrow([(375, 287), (435, 287)])
    d.arrow([(765, 287), (825, 287)])

    d.text(40, 432, "2  ANDROID APP", size=16, bold=True)
    d.box(40, 475, 335, 185, "Mobile host crate", "mobile/ (separate workspace)\nTauri commands + capability\nlinks rivian-app; no Axum.\nCross-compiled with the NDK\nfor three ABIs.", fill=GREEN)
    d.box(435, 475, 330, 185, "Android project", "mobile/gen/android\nKotlin shell: launch mode,\nclose, restart.\nHardened manifest; backup\nexclusion rules.", fill=GREEN)
    d.box(825, 475, 335, 185, "Signed APK", "Development: throwaway key,\n.dev application ID.\nRelease candidate: maintainer\nkeystore from protected CI\nsecrets; fails closed.", fill=AMBER)
    d.arrow([(375, 567), (435, 567)])
    d.arrow([(765, 567), (825, 567)])

    d.text(40, 722, "3  VERIFY AND DELIVER", size=16, bold=True)
    d.box(40, 765, 530, 200, "Verification", "Desktop suite unchanged (shared crates).\nMobile command tests on the mock runtime.\nLock parity for shared dependencies.\nInterface route / command consistency.\nEmulator smoke test of the built APK.", fill=GREEN)
    d.box(630, 765, 530, 200, "Delivery bundle (CI artifact)", "APK + SHA-256 + signer certificate digest\nBUILD.json: revision, locks, tools, ABIs\nSPDX + CycloneDX SBOMs\nThird-party notices + GPLv3 license\nCorresponding source archive", fill=BLUE)
    d.arrow([(570, 865), (630, 865)])
    d.box(40, 1000, 1120, 90, "Nothing is published", "No store upload, tag or release. A checksum detects changes; only a verified signer certificate identifies a publisher.", fill=AMBER, dashed=True)
    d.footer("Unverified until recorded in STATUS.md: CI execution, device installation and release signing.")
    return d.save()


def installation():
    d = Diagram("android-installation.png", "Install and start on Android", "Sideload one APK. No store account, computer or developer tools are required.", height=1240, kicker=KICKER)
    d.text(40, 162, "INSTALL", size=16, bold=True)
    d.box(40, 205, 335, 200, "1  Get the bundle", "Download the Android artifact\nfrom a successful GitHub\nActions run. Extract the ZIP.\nIt holds the APK, checksums,\nnotices and source.", fill=BLUE)
    d.box(435, 205, 330, 200, "2  Check the file", "Compare the APK SHA-256\nwith SHA256SUMS.\nRelease candidates: compare\nthe signer certificate digest\nwith the published value.", fill=GREEN)
    d.box(825, 205, 335, 200, "3  Allow this install", "Open the APK on the device.\nAndroid asks to allow installs\nfrom that one app (Files or\nbrowser). Allow, install, then\nturn the permission off again.", fill=AMBER)
    d.arrow([(375, 305), (435, 305)])
    d.arrow([(765, 305), (825, 305)])

    d.text(40, 467, "START", size=16, bold=True)
    d.box(40, 510, 335, 200, "4  Open My Rivian Data", "Tap My Rivian Data for your\naccount, or My Rivian Data\n(Sample) for fictional vehicles.\nNo terminal, browser page\nor launch link.", fill=BLUE)
    d.box(435, 510, 330, 200, "5  Sign in", "Enter your Rivian email and\npassword; complete verification\nif asked. Passwords are never\nsaved. Remember sign-in is\noptional.", fill=GREEN)
    d.box(825, 510, 335, 200, "6  Use your data", "Choose a vehicle. Overview,\nCharging, Vehicle health and\nLocation. Start live updates\nwhile the app is open.\nDeveloper tools are separate.", fill=BLUE)
    d.arrow([(375, 610), (435, 610)])
    d.arrow([(765, 610), (825, 610)])

    d.text(40, 772, "KEEP, UPDATE OR REMOVE", size=16, bold=True)
    d.box(40, 815, 530, 185, "Update", "Install a newer APK signed with the same key.\nAndroid refuses a different signer.\nDevelopment builds use a new key each build:\nuninstall the earlier development build first.\nThere is no automatic updater.", fill=GREEN)
    d.box(630, 815, 530, 185, "Finish or remove", "Disconnect account or End session removes\nremembered sign-in. Close app keeps it.\nUninstall removes the app, its data and the\nKeystore-protected session from the device.", fill=BLUE)
    d.box(40, 1035, 1120, 115, "Limits", "Development builds are not signed by an identified publisher and are separate from release candidates.\nAndroid 7.0 or newer with a current Android System WebView. Real-account compatibility is unverified.", fill=AMBER, dashed=True)
    d.footer("Sideload only. Google Play, F-Droid and automatic updates are not provided.")
    return d.save()


def render():
    return [context(), dataflow(), build_pipeline(), installation()]


if __name__ == "__main__":
    for path in render():
        print(path.name)
```

</details>

- [ ] **Step 3: Render with the other diagrams and update the desktop context note**

<details>
<summary><code>git diff -- docs/diagrams/render.py docs/diagrams/context_dataflow.py</code> (29 lines)</summary>

```diff
diff --git a/docs/diagrams/context_dataflow.py b/docs/diagrams/context_dataflow.py
index 9e84df8..d4885f4 100644
--- a/docs/diagrams/context_dataflow.py
+++ b/docs/diagrams/context_dataflow.py
@@ -29,7 +29,7 @@ def context():
     d.text(850, 1044, "Verified TLS", size=16)
     d.arrow([(1050, 1100), (1050, 735)])
     d.box(40, 1100, 530, 165, "Explicit --demo mode", "Fictional vehicles and fixed sample readings.\nNo credential entry or outbound Rivian traffic.\nFailed live requests never become demo data.\nPhysical controls and enrollment remain blocked.", fill=AMBER)
-    d.box(40, 1310, 1120, 90, "Phase 2: Tauri on Android / iOS · not implemented", "Reuse native Rust + React through native invocations, without an Axum server on the phone.", fill=AMBER, dashed=True)
+    d.box(40, 1310, 1120, 90, "Android app · same native core through Tauri", "Fixed in-process commands, no Axum server on the phone; see the Android diagrams. iOS is not implemented.", fill=AMBER, dashed=True)
     d.footer("Unverified: real accounts, cross-OS acceptance, release signing and independent Anthropic acceptance.")
     return d.save()
 
diff --git a/docs/diagrams/render.py b/docs/diagrams/render.py
index 39afbd6..ad2aa18 100644
--- a/docs/diagrams/render.py
+++ b/docs/diagrams/render.py
@@ -1,9 +1,10 @@
 """Regenerate all standalone documentation PNGs without running the app."""
 
+from android import render as render_android
 from build_installation import render as render_build_installation
 from context_dataflow import render as render_context_dataflow
 
 
 if __name__ == "__main__":
-    for path in render_context_dataflow() + render_build_installation():
+    for path in render_context_dataflow() + render_build_installation() + render_android():
         print(path.name)
```

</details>

Run: `python docs/diagrams/render.py`
Expected: eight file names are printed, ending with the four `android-*.png` files. `git status --short docs/diagrams` shows the four new PNGs and a modified `system-context.png`; the other three existing PNGs are unchanged.

- [ ] **Step 4: Look at every new diagram**

Open the four `docs/diagrams/android-*.png` files and `docs/diagrams/system-context.png`. Expected: no text crosses a box edge or an arrow, every box label is readable, and each footer states what is unverified. Adjust coordinates in `android.py` and re-render if anything overlaps.

- [ ] **Step 5: List the diagrams**

<details>
<summary><code>git diff -- docs/diagrams/README.md</code> (32 lines)</summary>

```diff
diff --git a/docs/diagrams/README.md b/docs/diagrams/README.md
index 3d3e2f4..28baa26 100644
--- a/docs/diagrams/README.md
+++ b/docs/diagrams/README.md
@@ -11,6 +11,10 @@ identifies scope or acceptance limits. Labels carry the meaning as well as color
 | [Data flow](data-flow.png) | Protected bootstrap, sign-in or restoration, fixed reads, native WebSocket updates and confirmed nickname change | [Architecture](../ARCHITECTURE.md#session-sequence) |
 | [Build pipeline](build-pipeline.png) | Locked setup, shared Rust/WASM, React bundle, native executable, verification and desktop packaging | [Developer guide](../DEVELOPER-GUIDE.md#build-from-source) |
 | [Installation and startup](installation-startup.png) | Source/package paths, platform matching, local connection, owner views and session controls | [Owner guide](../OWNER-GUIDE.md#get-started), [README](../../README.md#start-the-app) |
+| [Android system context](android-system-context.png) | App interface, native core inside the app, Android Keystore, two launcher entries and direct Rivian access | [Architecture](../ARCHITECTURE.md#android-host) |
+| [Android data flow](android-data-flow.png) | Launcher entry and local session, sign-in or restoration, fixed commands, foreground-only live updates, end or close | [Architecture](../ARCHITECTURE.md#android-host) |
+| [Android build and delivery](android-build-pipeline.png) | Shared sources, mobile host crate, Android project, signed APK, verification and the delivery bundle | [Android developer guide](../ANDROID-DEVELOPER-GUIDE.md) |
+| [Android installation](android-installation.png) | Get and check the bundle, allow one install, open, sign in, update and remove | [Android owner guide](../ANDROID-OWNER-GUIDE.md#install) |
 
 The Phase 1 architecture remains Rust/Axum + React + shared Rust/WASM. Native Rust
 owns account identity, resource ownership, account epochs and cancellation. The
@@ -37,12 +41,13 @@ Portable archives and native desktop packaging are implemented: Linux DEB/RPM,
 macOS app/DMG and Windows NSIS installer. Development delivery is unsigned; release
 signing and notarization require external credentials and verified evidence.
 Real-account acceptance, cross-OS owner acceptance, signing and independent
-Anthropic acceptance remain unverified. Android/iOS Tauri apps are Phase 2 work and
-are not implemented; they will invoke native Rust without an Axum server on the phone.
+Anthropic acceptance remain unverified. The Android app invokes native Rust through
+Tauri without an Axum server on the phone; device and real-account acceptance are
+unverified. An iOS app is not implemented.
 
 ## Edit and regenerate
 
-The editable sources are `context_dataflow.py` and `build_installation.py`;
+The editable sources are `context_dataflow.py`, `build_installation.py` and `android.py`;
 `drawing.py` supplies the shared styles and layout primitives. PNGs are rendered
 at twice the layout resolution for standalone viewing. Commit the generators and
 their rendered PNGs together when the implementation changes.
```

</details>

- [ ] **Step 6: Commit**

```bash
git add docs/diagrams
git commit -m "Add Android context, data-flow, build and installation diagrams"
```

### Task 12: Android owner guide with installation instructions

**Files:**
- Create: `docs/ANDROID-OWNER-GUIDE.md`
- Modify: `README.md`, `docs/OWNER-GUIDE.md`

**Interfaces:**
- Consumes: `docs/diagrams/android-installation.png` (Task 11); the artifact name `my-rivian-data-Android-development` and bundle file names (Phase D Task 9); the launcher names **My Rivian Data Dev** and **My Rivian Data Dev (Sample)** (Phase C Task 7).
- Produces: anchors `#install`, `#sign-in-and-privacy`, `#live-updates`, `#update-or-remove` used by other documents.

- [ ] **Step 1: Check the facts the guide states**

Run: `gh api "repos/asanderson/my-rivian-data/actions/workflows/android.yml/runs?per_page=1&status=success" --jq '.workflow_runs[0].html_url'` and download that run's artifact.
Expected: a run URL is printed and the extracted artifact contains the files the guide's table lists. If a name differs, change the guide to match the bundle, not the other way round.

- [ ] **Step 2: Write the owner guide**

<details>
<summary><code>docs/ANDROID-OWNER-GUIDE.md</code> (171 lines)</summary>

```markdown
# Android owner guide

[Project overview](../README.md) · [Desktop owner guide](OWNER-GUIDE.md) · [Android developer guide](ANDROID-DEVELOPER-GUIDE.md)

**Your vehicles. Your data.** My Rivian Data for Android is the same app as the
desktop version, installed on your phone or tablet. Choose your vehicle, then use
**Overview**, **Charging**, **Vehicle health** and **Location**. The app requests
available information directly from Rivian. Developer tools are separate from the
everyday owner views.

This is an unofficial development build. Real account, vehicle, firmware and
device compatibility have not been verified. See [implementation status](STATUS.md)
for recorded evidence and the checks that have not been run.

## What you need

- A phone or tablet with **Android 7.0 or newer**.
- A current **Android System WebView** (or Chrome), version 116 or newer. Update it
  from your app store if the app asks you to.
- A GitHub account to download the app bundle from a workflow run.

The app is not in Google Play or F-Droid. You install it yourself from an APK
file; Android calls this sideloading.

## Install

![Install a checked APK, allow the install once, open the app and sign in](diagrams/android-installation.png)

1. **Get the bundle.** Sign in to GitHub and open the project's
   [Actions](https://github.com/asanderson/my-rivian-data/actions) page. Choose the
   latest successful **Verify My Rivian Data for Android** run and download the
   artifact named `my-rivian-data-Android-development`. Extract the ZIP file. It
   contains:

   | File | Purpose |
   | --- | --- |
   | `my-rivian-data-VERSION-android-development.apk` | The app |
   | `SHA256SUMS` | Checksums of every file in the bundle |
   | `BUILD.json` | Source revision, signer certificate digest and build facts |
   | `START-HERE.txt` | These steps in short form |
   | `SBOM.*.json`, `*THIRD-PARTY-NOTICES.md`, `LICENSE` | Dependency inventory, notices and the GPLv3 license |
   | `source.tar.gz` | The corresponding source, including all license texts |

2. **Check the file.** On a computer, open a terminal in the extracted folder:

   | System | Command |
   | --- | --- |
   | Linux | `sha256sum --check SHA256SUMS` |
   | macOS | `shasum -a 256 -c SHA256SUMS` |
   | Windows PowerShell | `Get-FileHash -Algorithm SHA256 *.apk`, then compare with the APK line in `SHA256SUMS` |

   A matching checksum shows the file was not changed after the bundle was made.
   It does not tell you who made it. Development builds are signed with a key
   created for that one build and identify no publisher.

3. **Copy the APK to your device**, for example over USB, or download and extract
   the bundle on the device itself.

4. **Install.** Open the APK in the **Files** app. Android asks whether Files may
   install unknown apps. Choose **Settings**, turn on **Allow from this source**,
   go back and choose **Install**. Android or Play Protect may warn that it does
   not recognize the developer. That is expected for a development build; continue
   only if you trust where you got the file.

5. **Turn the permission off again.** Open **Settings → Apps → Special app access →
   Install unknown apps**, choose the app you used and turn **Allow from this
   source** off. The wording varies by Android version and manufacturer.

6. **Open the app.** Two entries appear in your launcher:

   | Launcher entry | What it opens |
   | --- | --- |
   | **My Rivian Data Dev** | Sign-in for your Rivian account |
   | **My Rivian Data Dev (Sample)** | Fictional vehicles and fixed sample readings; no account |

   Signed release candidates use the names **My Rivian Data** and
   **My Rivian Data (Sample)** and install as a separate app.

## Sign in and privacy

Tap **My Rivian Data**, then enter your Rivian email and password. Enter the
verification code if Rivian requests one. **Resend verification code** asks Rivian
for another code; requests are limited and do not extend the ten-minute expiry.

Your password is used for sign-in and never saved by the app. Android or your
password manager may separately offer to save it; that choice is yours and is
outside the app. Your Rivian session stays in the app's memory by default and is
never shown to the interface, written to a plain file or included in a backup.

Choose **Remember sign-in on this device** only when you want a reusable session
kept for the next time you open the app. It is encrypted with a key held by
**Android Keystore** and stored in the app's private storage. It is excluded from
cloud backup and device-to-device transfer, so a new phone always needs a new
sign-in. Saved sessions are checked with Rivian when the app starts, including
your account identity and vehicle list, and can expire. If Keystore is
unavailable, memory-only sign-in still works and the app says so.

The app asks for one Android permission, network access, which it uses to reach
Rivian. It does not use your location, contacts, camera, microphone or files.

## Use your data

Use **Vehicle** to choose a vehicle returned for your account. **Refresh data**
requests a new snapshot. Missing values mean that Rivian did not supply usable
data; they do not mean zero, a fault or an unlocked vehicle. The four views work
as described in the [desktop owner guide](OWNER-GUIDE.md#overview): battery charge
is not battery health, tire pressure is not a tire-condition assessment, and the
charge limit is a readout, not a control.

### Live updates

Choose **Start live updates** to receive available telemetry for the selected
vehicle **while the app is open on screen**. When you switch to another app, lock
the screen or go to the home screen, live updates stop. Start them again when you
return. The app does not collect data in the background and shows no notification.

### Sample data

Tap **My Rivian Data (Sample)** to explore **Demo R1T** and **Demo R1S** with
fictional locations and fixed timestamps. Sample mode never accepts Rivian
credentials, reads a remembered sign-in or contacts Rivian. If the app is already
open in the other mode, it asks before restarting; the two modes never mix.

## Finish, close or leave

| Control | Effect |
| --- | --- |
| **Disconnect account** | Clears the account connection, stops live updates and attempts to remove remembered sign-in; you can sign in again |
| **End session** | Also ends the local session. Choose **Open a new session** to continue |
| **Close app** | Clears the app's memory and removes it from recent apps; a remembered sign-in is kept |
| Android **Back** or **Home** | Leaves the app running in the background; live updates stop |

A session also ends after one hour without use or eight hours in total. Choose
**Open a new session**; a remembered sign-in is checked again automatically.

Disconnecting or ending the session attempts remote Rivian logout. Local access is
removed even if the network fails; remote revocation cannot be guaranteed when
Rivian is unreachable. If saved-session removal fails, the app reports it.

## Update or remove

**Update.** Download a newer bundle and install its APK the same way. Android only
updates an app when the new APK is signed with the same key. Every development
build has a new key, so **uninstall the earlier development build first**;
uninstalling also removes its data and any remembered sign-in. There is no
automatic updater and no rollback: Android refuses to install an older version
over a newer one.

**Remove.** Open **Settings → Apps → My Rivian Data → Uninstall**. This removes the
app, its data and the Keystore-protected session from the device.

## Help

| What you see | What to do |
| --- | --- |
| "App not installed" | Uninstall an earlier development build, or free storage space, then install again |
| "This device needs a newer system WebView" | Update Android System WebView (or Chrome) from your app store |
| Play Protect warns about the app | Expected for a sideloaded development build; continue only if you trust the source and the checksum matched |
| Session ended or expired | Choose **Open a new session** |
| Sign-in or verification fails | Follow the displayed error; resend when allowed or start over after expiry; use the official app to resolve an unsupported challenge |
| Protected storage unavailable | Unlock the device and try again; memory-only sign-in remains available |
| Live updates stopped | Expected after leaving the app; choose **Start live updates** again |
| A vehicle or value is missing | Check the account and selected vehicle; an asleep vehicle may not report new values |
| Values never change in sample mode | Expected: sample readings and times are fixed examples |

## For developers

Open **Developer tools → API explorer** for the fixed reviewed catalog and bounded
request and response JSON, as on desktop. **About and licenses** at the bottom of
each page shows the version, source revision and third-party notices. See the
[Android developer guide](ANDROID-DEVELOPER-GUIDE.md) to build the app yourself.
```

</details>

- [ ] **Step 3: Link it from the opening documentation**

In `README.md`, after the paragraph that ends `before treating a development build as a supported release.`, add:

```markdown
An **Android app** with the same views is built from the same code and installed
from an APK. See the [Android owner guide](docs/ANDROID-OWNER-GUIDE.md) for
step-by-step installation.
```

In `README.md`, replace `Android/iOS apps are not implemented.` with `The Android app is delivered as a sideloaded development APK; an iOS app is not implemented.`

In `README.md`, replace the sentence `Phase II will reuse Rust and React through Tauri native invocations on Android/iOS; those mobile hosts are not implemented.` with `The Android host links the same Rust crates into Tauri and invokes fixed native commands without an Axum server; an iOS host is not implemented.` and add these two list items after the `Developer guide` item:

```markdown
- [Android owner guide](docs/ANDROID-OWNER-GUIDE.md)
- [Android developer guide](docs/ANDROID-DEVELOPER-GUIDE.md)
```

In `docs/OWNER-GUIDE.md`, replace `Android/iOS applications are not implemented. A mobile-width browser layout` with `An Android app is available as a sideloaded APK; see the [Android owner guide](ANDROID-OWNER-GUIDE.md). An iOS application is not implemented. A mobile-width browser layout`.

- [ ] **Step 4: Check links and commit**

Run: `grep -o '](\([^)#h][^)#]*\)' docs/ANDROID-OWNER-GUIDE.md | sed 's/](//' | sort -u | while read -r target; do test -e "docs/$target" || echo "missing: $target"; done`
Expected: no output.

```bash
git add README.md docs/OWNER-GUIDE.md docs/ANDROID-OWNER-GUIDE.md
git commit -m "Add Android owner guide with installation instructions"
```

### Task 13: Developer, architecture, security, release and acceptance documentation

**Files:**
- Create: `docs/ANDROID-DEVELOPER-GUIDE.md`
- Modify: `docs/ARCHITECTURE.md`, `docs/SECURITY-REVIEW.md`, `docs/RELEASE.md`, `docs/ACCEPTANCE.md`, `docs/DEVELOPER-GUIDE.md`

**Interfaces:**
- Consumes: diagrams from Task 11; script and workflow names from Phases C and D.
- Produces: anchors `ARCHITECTURE.md#android-host`, `SECURITY-REVIEW.md#android-boundary`, `RELEASE.md#android`, `ACCEPTANCE.md#android-device-acceptance`.

- [ ] **Step 1: Write the Android developer guide**

<details>
<summary><code>docs/ANDROID-DEVELOPER-GUIDE.md</code> (144 lines)</summary>

````markdown
# Android developer guide

[Android owner guide](ANDROID-OWNER-GUIDE.md) · [Developer guide](DEVELOPER-GUIDE.md) · [Architecture](ARCHITECTURE.md)

The Android app is a Tauri host that links the same native Rust core as the
desktop app and shows the same React interface. There is no Axum server and no
local HTTP port on the device. Real-account, device and signing acceptance are
recorded in [implementation status](STATUS.md); nothing here claims them.

![Android build and delivery: shared sources, mobile host, signed APK, verification and bundle](diagrams/android-build-pipeline.png)

## Project layout

| Path | Responsibility |
| --- | --- |
| `crates/rivian-app` | Transport-neutral application service used by both hosts: mode, local session, admission, operations, confirmations, telemetry orchestration, sanitized errors |
| `mobile/` | Separate Cargo workspace for the Tauri host (`rivian-mobile`), its own `Cargo.lock`, `tauri.conf.json` and capability file |
| `mobile/src/command_names.rs` | The fixed command list, shared by `build.rs`, the handler and the tests |
| `mobile/src/commands.rs` | One command per local route; each delegates to `AppService` |
| `mobile/src/shell.rs` | Rust bridge to the Kotlin shell (launch mode, close) |
| `mobile/gen/android` | Android project: manifest, Kotlin shell, Gradle signing and channel configuration |
| `ui/src/host.ts` | Host detection, the route-to-command table and host-specific wording |
| `scripts/android-*.mjs` | Verify, build, package, notices, development key, smoke test |

`mobile/` is deliberately outside the root workspace. Desktop builds never compile
Tauri, and the desktop lock, SBOMs and notices describe only the desktop graph.
`node scripts/check-mobile-lock.mjs` fails when a dependency of the shared crates
resolves to different versions in `Cargo.lock` and `mobile/Cargo.lock`.

## Commands

The interface calls `request('/api/...')` on both hosts. On Android `ui/src/host.ts`
maps each path to one Tauri command with the same JSON body. Nothing else is
registered, and the capability file grants only these commands to the bundled
interface in the `main` window. Calls from any other origin are refused.

| Local route | Command | Local route | Command |
| --- | --- | --- | --- |
| `/api/session` | `local_session` | `/api/validate` | `validate` |
| `/api/logout` | `end_session` | `/api/execute` | `execute` |
| `/api/application/quit` | `close_app` | `/api/catalog/admit` | `admit_document` |
| `/api/catalog` | `catalog` | `/api/commands/prepare` | `prepare_command` |
| `/api/vehicles` | `vehicles` | `/api/commands/execute` | `execute_command` |
| `/api/account` | `account` | `/api/telemetry` | `telemetry_snapshot` |
| `/api/account/vault` | `account_vault` | `/api/telemetry/start` | `telemetry_start` |
| `/api/account/remember` | `account_remember` | `/api/telemetry/stop` | `telemetry_stop` |
| `/api/account/login` | `account_login` | `/api/account/otp` | `account_otp` |
| `/api/account/otp/resend` | `account_resend` | `/api/account/logout` | `account_logout` |
| `/api/about` | `about` | | |

A failure is returned as `{ "status", "code", "message" }` and becomes the same
`ApiError` the desktop host produces. To add a command, add it to
`command_names.rs`, `commands.rs`, the handler list in `lib.rs`,
`capabilities/main.json` and `NATIVE_ROUTES`; the tests fail when these disagree.

## Prerequisites

Everything in the [developer guide](DEVELOPER-GUIDE.md#build-from-source), plus:

- **JDK 21** with `JAVA_HOME` set.
- **Android SDK** with Platform 37, Build-Tools, Platform-Tools and Command-line
  Tools, with `ANDROID_HOME` set. Android Studio's SDK Manager installs these.
- **Android NDK** with `NDK_HOME` set to its directory under `$ANDROID_HOME/ndk/`.
- Rust targets, installed by the build script:
  `aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android`.
- On Linux, for the host-side command tests: `sudo apt-get install libwebkit2gtk-4.1-dev`.

## Verify without an Android SDK

```text
node scripts/setup.mjs
node scripts/android-verify.mjs
```

This builds the interface, checks formatting and lints, runs the mobile command
tests on Tauri's mock runtime with the real configuration and capability file,
checks lock parity and checks that the Android notices match the mobile lock.

## Build, package and test an APK

```text
node scripts/android-dev-key.mjs
node scripts/android-build.mjs
node scripts/android-package.mjs
node scripts/android-smoke.mjs --start-emulator
```

`android-dev-key.mjs` creates a throwaway signing key outside the repository and
writes `mobile/gen/android/keystore.properties`, which is ignored by Git. Android
installs only signed packages, so there is no unsigned build. Commit your changes
before packaging: the bundle includes the corresponding source for `HEAD`.

The bundle is written to `dist/android/`. Packaging reads the APK back and refuses
one that is debuggable, has an unexpected application ID, version, API level or
native libraries, or is not signed by exactly one key. The smoke test installs the
packaged APK and checks both launcher entries, the mode restart, session end and
reopen, **Close app** and the package flags. It never signs in.

To iterate on a connected device or running emulator:

```text
cd mobile
node node_modules/@tauri-apps/cli/tauri.js android dev
```

## Signing and channels

| Channel | Application ID | Signed with | Launcher names |
| --- | --- | --- | --- |
| `development` (default) | `org.myriviandata.app.dev` | Throwaway key per build | My Rivian Data Dev |
| `release` | `org.myriviandata.app` | Maintainer keystore | My Rivian Data |

Set `RIVIAN_ANDROID_CHANNEL=release` only with the maintainer keystore. Release
packaging also requires `RIVIAN_ANDROID_CERT_SHA256` and refuses an APK whose
signer certificate differs. The manual **Build signed Android release candidate**
workflow requires every secret before it builds anything and publishes nothing;
see [release](RELEASE.md#android).

## Dependencies and notices

`mobile/Cargo.lock` is seeded from the desktop lock so shared crates stay aligned:

```text
cp Cargo.lock mobile/Cargo.lock
cargo metadata --manifest-path mobile/Cargo.toml --format-version 1 > /dev/null
node scripts/check-mobile-lock.mjs
```

After any change to `mobile/Cargo.lock`, regenerate the notices index and retain
newly published license files:

```text
cargo fetch --manifest-path mobile/Cargo.toml --locked
node scripts/android-notices.mjs
```

## Security boundary

See [architecture](ARCHITECTURE.md#android-host) and the
[security review](SECURITY-REVIEW.md#android-boundary). In short: native Rust keeps
account authority and revalidates every operation; the interface holds no secret;
only fixed commands exist; the launcher entry fixes the mode for the process;
remembered sign-in is opt-in and Keystore-protected with no fallback; backups and
device transfer are excluded; live updates are foreground-only.
````

</details>

- [ ] **Step 2: Add the Android host to the architecture document**

In `docs/ARCHITECTURE.md`: replace `Phase II Tauri Android/iOS hosts are not implemented.` with `The Android host is described under [Android host](#android-host); an iOS host is not implemented.`; replace `The planned mobile host will invoke native Rust through Tauri; it will not run an Axum loopback server.` with `The Android host invokes native Rust through Tauri; it runs no Axum loopback server.`; replace `Phase II mobile lifecycle, Tauri hosts and device/store packaging are not implemented.` with `iOS, store packaging and an automatic updater are not implemented.` Insert this section directly above `## References and licensing`:

<details>
<summary><code>docs/ARCHITECTURE.md (new section)</code> (35 lines)</summary>

```markdown
## Android host

The Android app links the same native crates into a Tauri host. There is no Axum
server and no local port. The interface is the same bundle; `ui/src/host.ts` maps
each local route to one fixed command.

![Android system context: interface, native core, Android Keystore and Rivian](diagrams/android-system-context.png)

| Component | Responsibility |
| --- | --- |
| `rivian-app` | Transport-neutral `AppService`: launch-fixed mode, local-session lifetime, admission (local session plus native account epoch), every operation, one-use confirmations, telemetry orchestration, sanitized `ServiceError`, strict request types. Used by both hosts |
| `mobile/` (`rivian-mobile`) | Separate Cargo workspace. Registers 21 fixed commands that delegate to `AppService`; its capability file grants only those commands to the bundled interface in window `main` |
| `mobile/gen/android` | Manifest, Kotlin shell (launch mode, close, restart), signing and channel configuration |

| Desktop control | Android equivalent |
| --- | --- |
| Loopback bind, exact Host and Origin, fetch-metadata checks | No listener. Tauri accepts commands only from the bundled interface; every other origin is refused |
| One-use launch fragment, cookie, tab capability, CSRF | Not used: the page holds no secret and there is no ambient-credential channel |
| Idle and absolute local-session limits; epoch capture, recheck and cancellation; fixed catalog; confirmations | The same code in `rivian-app` and `rivian-api` |
| 32 KiB body limit | The same bound applied to each parsed command body, with the same strict request types |
| OS credential store, opt-in only | Android Keystore-encrypted entry in app-private storage; no plaintext or mock fallback; excluded from backup and device transfer |
| `--demo` at process launch | The launcher entry fixes the mode when the process starts; the other entry restarts the app after confirmation |

The Kotlin shell records which launcher entry started the process before native
code starts. Rust reads it once and constructs a live or demo `AppService`; no
command can change it. `local_session` recovers the open local session after an
interface reload or opens a new one and attempts remembered restoration. Android's
pause event stops the selected-vehicle stream: live updates are foreground-only,
and there is no background service, notification or disk history.

![Android flow: open, connect, run an admitted operation, live updates](diagrams/android-data-flow.png)

A debuggable build, a rooted or compromised device, an outdated system WebView,
screenshots and the recent-apps thumbnail are outside this boundary. Real-account,
physical-device and signing acceptance are recorded in [status](STATUS.md).
```

</details>

- [ ] **Step 3: Add the Android boundary to the security review**

In `docs/SECURITY-REVIEW.md`, insert this section directly above `## External gates`, and replace `Phase II Tauri/mobile implementation and device/store security work are also pending.` with `Android physical-device acceptance, a signed Android release candidate and independent review of the Android boundary are also pending.`

<details>
<summary><code>docs/SECURITY-REVIEW.md (new section)</code> (29 lines)</summary>

```markdown
## Android boundary

Scope: the Tauri host in `mobile/`, the Kotlin shell and manifest, the Android
Keystore credential backend and the APK pipeline. The shared service and native
transport are the same code reviewed above. Source review and deterministic tests
are not a device penetration test, and no real account or vehicle was used.

| Threat | Implemented boundary | Residual risk or limit |
| --- | --- | --- |
| Another app or web page invoking native operations | No network listener. Tauri access control grants 21 fixed commands to the bundled interface in window `main` only; no remote origin, plugin or core API is granted. Only the launcher activity and its sample alias are exported; no deep links, providers, intent data or extras are consumed | Another app can open the app, as any launcher can |
| Mode confusion | The launcher entry fixes live or sample mode before native code starts; no command changes it; the other entry restarts the process after confirmation; sample mode has no native client | An unrecognized launch is treated as live, never as sample with credentials |
| Token or credential disclosure | The interface holds no secret. Tokens stay native; failures are fixed `{status, code, message}` values; access-control refusals are replaced by a generic error | Transient input exists in WebView and native memory |
| Remembered sign-in exposure | Explicit opt-in; encrypted with an Android Keystore key in app-private storage; `allowBackup="false"` and data-extraction exclusions; any store error reports unavailable and leaves memory-only sign-in | Protection inherits the device, its lock screen and its Keystore implementation; a rooted device is outside the boundary |
| Stale or cross-account work | Admission captures the local session and native account epoch at command entry; the service rechecks both before releasing results; a later local session never inherits earlier work | Cancellation cannot undo a request already accepted remotely |
| Background collection | The pause event stops the stream and the interface turns live updates off when hidden; no service, notification or disk history | Android may keep the paused process in memory |
| Tampered or swapped APK | Non-debuggable release builds only; packaging reads the APK back and refuses an unexpected application ID, version, API level, native libraries, debuggable flag or signer count; release candidates must match the expected signer certificate; development builds use a throwaway key and a separate application ID | A checksum detects changes; only a signer certificate verified through an independent channel identifies a publisher |
| Network interception | Same Rust transport: fixed TLS destinations, bundled WebPKI roots, no redirects or system proxy. User-installed device certificates are not trusted | A VPN or captive portal can block access |
| Outdated WebView | A version check replaces the interface with an update notice | The WebView is a system component the app does not ship |

Android regression requirements, in addition to the list above:

10. Commands from a non-local origin, unlisted commands and bodies with unknown
    fields or above the size bound are refused; the capability file, handler list,
    command list and interface route table stay identical.
11. Both launcher entries start the expected mode; switching restarts the process;
    sample mode never reaches account, stream or command operations.
12. The installed package is not debuggable, disallows backup, requests only
    network access and exports only the two launcher entries.
13. Shared dependencies resolve to the same versions in both lock files.
```

</details>

- [ ] **Step 4: Add Android to release and acceptance**

In `docs/RELEASE.md`, insert directly above `## Primary packaging references`:

<details>
<summary><code>docs/RELEASE.md (new section)</code> (57 lines)</summary>

````markdown
## Android

| Target | CI build image | Output | Runtime baseline to validate |
| --- | --- | --- | --- |
| Android `arm64-v8a`, `armeabi-v7a`, `x86_64` | `ubuntu-24.04` with the runner's Android SDK, NDK and JDK 21 | One universal `.apk` in a bundle with checksums, `BUILD.json`, SBOMs, notices, license and source | Android 7.0 (API 24) or newer; Android System WebView 116 or newer |

The **Verify My Rivian Data for Android** workflow builds a development bundle on
every run. A development APK is a non-debuggable release build signed with a key
generated in that run and discarded; it uses the application ID
`org.myriviandata.app.dev` and identifies no publisher. No workflow uploads to a
store, creates a tag or publishes a release.

```text
node scripts/android-verify.mjs
node scripts/android-dev-key.mjs
node scripts/android-build.mjs
node scripts/android-package.mjs
node scripts/android-smoke.mjs --start-emulator
```

Packaging rejects a dirty tree, reads the APK back with `apksigner` and `aapt2`,
and refuses one that is debuggable, has an unexpected application ID, version,
API level or native libraries, or is not signed by exactly one key. `BUILD.json`
records the source revision, all four lock digests, the application facts and the
signer certificate SHA-256 digest.

### Signed Android release candidate

`android-release.yml` is manual-only and uses the `android-release` environment.
It requires **all** secrets below before building. A missing secret, a signer that
differs from the expected certificate, or a failed manifest signature stops the
workflow. Nothing is published.

| CI secret | Purpose |
| --- | --- |
| `RIVIAN_ANDROID_KEYSTORE_BASE64`, `RIVIAN_ANDROID_KEYSTORE_PASSWORD`, `RIVIAN_ANDROID_KEY_ALIAS` | Existing release keystore (PKCS12 or JKS) whose store and key share one password, and the key alias |
| `RIVIAN_ANDROID_CERT_SHA256` | Expected signer certificate SHA-256 digest, 64 lowercase hexadecimal characters |
| `RIVIAN_RELEASE_GPG_KEY`, `RIVIAN_RELEASE_GPG_PASSPHRASE` | The same release manifest key used for desktop candidates |

The keystore is written to the runner's temporary directory and removed after
packaging. Keep the release keystore safe and backed up: Android accepts an update
only from the same signer, so a lost key means a new application ID.

Owners verify a candidate with:

```text
gpg --verify RELEASE-SHA256SUMS.asc RELEASE-SHA256SUMS
sha256sum --check RELEASE-SHA256SUMS
apksigner verify --print-certs my-rivian-data-VERSION-android-release.apk
```

and compare the printed certificate digest with `BUILD.json` and with the
fingerprint published through a separate trusted channel. A public key or digest
bundled with an untrusted download does not establish publisher identity.

Install, update and removal steps for owners are in the
[Android owner guide](ANDROID-OWNER-GUIDE.md#install).
````

</details>

Append to `docs/ACCEPTANCE.md`:

<details>
<summary><code>docs/ACCEPTANCE.md (new section)</code> (27 lines)</summary>

```markdown
## Android device acceptance

The emulator smoke test installs the packaged APK and checks both launcher
entries, the mode restart, sample views, session end and reopen, **Close app** and
the package flags. It never signs in and is not device or account acceptance.

Before marking Android accepted, verify on at least one physical `arm64-v8a`
device and record each actual result in [implementation status](STATUS.md):

| Area | Check |
| --- | --- |
| Install | The APK checksum matches; Android installs it after the one-time permission; both launcher entries appear; Play Protect behavior is noted |
| Sample | **My Rivian Data (Sample)** shows fictional vehicles, offers no sign-in and makes no network request to Rivian |
| Mode switch | Tapping the other entry asks before restarting; after restart the other mode is shown; Cancel keeps the current mode |
| Sign-in | Real sign-in, verification code and resend stay inside the app; a wrong password shows the fixed error |
| Reads | Overview, Charging, Vehicle health and Location show available readings; missing values stay unavailable |
| Live updates | Start shows connection state and reporting times; leaving the app stops the stream, also while it is still connecting; returning shows it stopped |
| Remembered sign-in | Opt in, close the app, reopen: the session is restored after revalidation. Disconnect removes it. Uninstall removes it |
| Backup | A device backup and restore, or a device transfer, does not carry a remembered session |
| Session | End session then **Open a new session** works; an expired session shows the same control; **Close app** ends the process |
| Rotation and resume | Rotate, background and resume the app; the interface recovers without a second sign-in while the local session is open |
| Update and removal | A newer APK with the same signer updates in place; a different signer is refused; uninstall removes app data |
| WebView | On a device with an outdated System WebView the update notice appears |

Keep credentials and codes in the app. Record only sanitized outcomes: device
model, Android version, WebView version, app version and revision, and pass,
fail, blocked or not tested for each row. A blocked or untested row is not a pass.
```

</details>

- [ ] **Step 5: Link from the developer guide**

In `docs/DEVELOPER-GUIDE.md`, replace the `crates/rivian-app` project-layout row added in Phase A with `| \`crates/rivian-app\` | Transport-neutral application service used by the desktop host and the Android host |`, add the row `| \`mobile\` | Separate Cargo workspace for the Android host; see the [Android developer guide](ANDROID-DEVELOPER-GUIDE.md) |` below it, and add `- [Android developer guide](ANDROID-DEVELOPER-GUIDE.md)` as the first item under **Technical documentation**.

- [ ] **Step 6: Check anchors and commit**

Run: `for pair in "ARCHITECTURE.md:## Android host" "SECURITY-REVIEW.md:## Android boundary" "RELEASE.md:## Android" "ACCEPTANCE.md:## Android device acceptance"; do grep -q "^${pair#*:}\$" "docs/${pair%%:*}" || echo "missing heading in ${pair%%:*}"; done`
Expected: no output.

```bash
git add docs
git commit -m "Document the Android host, boundary, release and acceptance"
```

### Task 14: Acceptance run and status ledger

**Files:**
- Modify: `docs/STATUS.md`

**Interfaces:**
- Consumes: every script and workflow from Phases A to D; the checklist in `docs/ACCEPTANCE.md#android-device-acceptance`.
- Produces: an `## Android app` section whose every row is either the result of an actual run, with its date and revision, or the words `not run`.

- [ ] **Step 1: Run everything that can run and keep the output**

```bash
git rev-parse HEAD
node scripts/setup.mjs
node scripts/verify.mjs
npm run test:browser --prefix ui
node scripts/android-verify.mjs
node scripts/android-dev-key.mjs && node scripts/android-build.mjs && node scripts/android-package.mjs
node scripts/android-smoke.mjs --start-emulator
```

Expected: each command succeeds, or its failure is fixed and rerun. On a host without the Android SDK, take the build, packaging and smoke results from the green **Verify My Rivian Data for Android** run for the same revision and cite that run.

- [ ] **Step 2: Work through the device checklist if a device and the owner's account are available**

Follow `docs/ACCEPTANCE.md#android-device-acceptance` on a physical device. Record only sanitized outcomes. Anything not performed stays `not run`.

- [ ] **Step 3: Record the results**

Phase C rewrote the first paragraph of **Phase II and other future work** in `docs/STATUS.md`. Replace its first two sentences (the ones that begin `An Android Tauri host exists in source` and `iOS, app-store packaging, device tests for Android`) with `iOS, app-store packaging and Android background collection are not implemented.` If Step 2 was not carried out, keep device tests for Android in that list. The sentence about the native core already reads as needed. The dated **Android host** entry under Verification evidence stays as the record of Phase C. Insert this section directly above `## Phase II and other future work`, writing the actual date and the revision from Step 1 on the second line and replacing `not run` only in rows that were actually run, with the test counts or run URL as evidence:

<details>
<summary><code>docs/STATUS.md (new section)</code> (23 lines)</summary>

```markdown
## Android app

Updated: DATE-OF-THE-ACTUAL-RUN. Source revision: REVISION-THAT-WAS-RUN.

Implemented source, automated synthetic evidence and device acceptance are
separate. Replace each "not run" below only with the result of an actual run.

| Check | Result |
| --- | --- |
| `node scripts/verify.mjs` and both Chromium smoke suites after the shared-service refactor | not run |
| `node scripts/android-verify.mjs` (mobile command tests, lock parity, notices) | not run |
| Android cross-compilation and Gradle build (`node scripts/android-build.mjs`) | not run |
| Packaging checks (`node scripts/android-package.mjs`) | not run |
| Emulator smoke test (`node scripts/android-smoke.mjs --start-emulator`) | not run |
| Physical-device installation, update and removal | not run |
| Real Rivian sign-in, reads, live updates and remembered restore on Android | not run |
| Keystore-protected remembered session round trip on a device | not run |
| Backup and device-transfer exclusion on a device | not run |
| Signed release candidate with the maintainer keystore | not run |
| Independent adversarial review of the Android boundary | not run |

No Android resource, battery or performance measurement exists. Google Play,
F-Droid, an automatic updater and iOS are not implemented.
```

</details>

Also update the Rust and interface test totals in **Verification evidence** to the numbers printed in Step 1.

- [ ] **Step 4: Commit**

```bash
git add docs/STATUS.md
git commit -m "Record Android verification results and open acceptance gates"
```
