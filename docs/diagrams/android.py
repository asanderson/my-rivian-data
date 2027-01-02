"""Android app context, data flow, build and installation diagrams."""

from drawing import Diagram, GREEN, BLUE, AMBER, MUTED

KICKER = "MY RIVIAN DATA  /  PHASE 2  ·  ANDROID"


def context():
    d = Diagram("android-system-context.png", "System context · Android", "Your vehicles. Your data.  |  One installed app; direct Rivian account access.", height=1390, kicker=KICKER)
    d.box(405, 170, 390, 112, "Rivian owner", "Tap a launcher entry, connect\nand choose a vehicle.", fill=GREEN)
    d.rect(40, 325, 1120, 650, fill="#edf2e9")
    d.text(600, 347, "OWNER’S PHONE OR TABLET  ·  Android 7.0+  ·  WebView 116+", size=17, bold=True, center=True)
    d.arrow([(405, 220), (265, 220), (265, 405)])
    d.text(135, 275, "Use the app", size=16)
    d.box(70, 405, 430, 300, "App interface · system WebView", "Same owner views as the desktop app\nOverview · Charging · Health · Location\nSeparate developer explorer + JSON\nReact + shared Rust/WASM validation\nBundled pages only; no remote content\nRivian tokens never enter the interface", fill=BLUE)
    d.box(700, 405, 430, 300, "Native core · Rust inside the app", "Same account authority as desktop\nFixed reads + live WebSocket telemetry\n11 admitted RVMs; drop unrequested\nAccount epoch + worker cancellation\nTokens: memory-only by default\nNo HTTP listener on the phone", fill=GREEN)
    d.arrow([(500, 490), (700, 490)])
    d.text(600, 443, "Fixed commands", size=15, center=True)
    d.text(600, 466, "in-process", size=14, center=True)
    d.arrow([(700, 640), (500, 640)])
    d.text(600, 593, "Vehicle", size=15, center=True)
    d.text(600, 616, "data", size=15, center=True)
    d.text(65, 727, "Only the bundled interface can invoke the 21 fixed commands.", size=18, color=MUTED)
    d.box(70, 790, 610, 165, "Optional remembered session · Android Keystore", "Only after explicit owner opt-in; no passwords.\nEncrypted with a key held by Android Keystore.\nExcluded from backup and device transfer.\nRestoration rechecks session, identity and ownership.", fill=GREEN)
    d.arrow([(730, 705), (730, 870), (680, 870)])
    d.box(700, 1045, 430, 165, "Rivian services", "Fixed HTTPS + WSS destinations\nSign-in, verification and session state\nAccount / vehicle reads + Parallax\nConfirmed vehicle nickname change", fill=BLUE)
    d.arrow([(820, 705), (820, 1045)])
    d.text(850, 995, "Verified TLS", size=16)
    d.arrow([(1050, 1045), (1050, 705)])
    d.box(40, 1045, 570, 240, "Two launcher entries", "Development builds (no release candidate exists):\nMy Rivian Data Dev: Rivian account access.\nMy Rivian Data Dev (Sample): fictional vehicles only.\nRelease-channel names leave out “Dev”.\nThe entry fixes the mode when the app starts.\nSample mode accepts no credentials.", fill=AMBER)
    d.footer("Never observed: a real Rivian account or vehicle, a physical device, remembered sign-in, live updates or a release candidate.")
    return d.save()


def dataflow():
    d = Diagram("android-data-flow.png", "Open, connect, read and receive live updates", "Native Rust owns account authority; WASM validates bounded, non-secret inputs only.", height=1970, kicker=KICKER)
    d.text(40, 162, "1  OPEN THE APP", size=16, bold=True)
    d.box(40, 205, 335, 215, "Launcher entry", "My Rivian Data Dev, or\nMy Rivian Data Dev (Sample).\nRelease-channel names\nleave out “Dev”.\nThe choice is made before\nany interface exists.", fill=BLUE)
    d.box(435, 205, 330, 215, "Android shell", "Fix the mode for this process.\nStart the native core.\nLoad the bundled interface.\nNo launch link or local port.", fill=GREEN)
    d.box(825, 205, 335, 215, "Native local session", "Open one, or recover the open\none after an interface reload.\nOne-hour idle limit,\neight-hour absolute limit;\ntime asleep counts.\nNo Rivian tokens in replies.", fill=GREEN)
    d.arrow([(375, 312), (435, 312)])
    d.arrow([(765, 312), (825, 312)])
    d.text(40, 446, "Choosing the other entry asks before it restarts the app; a running process never changes mode.", size=17)

    d.text(40, 511, "2  CONNECT YOUR RIVIAN ACCOUNT", size=16, bold=True)
    d.box(40, 555, 335, 225, "Sign-in form", "Send email / password to\nthe native core in-process.\nComplete verification if asked.\nMemory-only is the default.\nNo password is saved.", fill=BLUE)
    d.box(435, 555, 330, 225, "Native authentication", "Authenticate / verify account.\nTokens remain native.\nExplicit opt-in uses Keystore.\nRestore opted-in session:\nrecheck session, identity\nand owned vehicles.", fill=GREEN)
    d.box(825, 555, 335, 225, "Rivian account service", "Fixed HTTPS destinations.\nSign-in / verification / session.\nIdentity and owned vehicles.\nFailure returns a safe error.\nNo invented refresh exchange.", fill=BLUE)
    d.arrow([(375, 667), (435, 667)])
    d.arrow([(765, 667), (825, 667)])
    d.text(40, 806, "An unavailable Keystore leaves memory-only sign-in available; there is no plaintext fallback.", size=17)

    d.text(40, 871, "3  AUTHORIZE AND RUN AN ADMITTED OPERATION", size=16, bold=True)
    d.rect(40, 912, 525, 400, fill="#edf3f9")
    d.rect(635, 912, 525, 400, fill="#edf2e9")
    d.text(62, 929, "INTERFACE  /  React + Rust/WASM", size=16, bold=True)
    d.text(657, 929, "NATIVE CORE  /  Rust", size=16, bold=True)
    d.box(65, 972, 475, 190, "A  Submit a bounded request", "Owner feature or developer fixed operation.\nWASM validates non-secret inputs only.\nOne fixed command per local route.\nInterface validation grants no authority.", fill=BLUE)
    d.box(660, 972, 475, 190, "B  Reauthorize before execution", "Recheck local session + native account epoch.\nValidate fixed operation + bounded variables.\nExact documents resolve to existing local IDs.\nCheck ownership; never proxy imported queries.\n33 fixed reads / confirmed rename only.", fill=GREEN)
    d.arrow([(540, 1067), (660, 1067)])
    d.box(660, 1190, 475, 110, "C  Dispatch fixed request", "Fixed document + HTTPS route; bounded replies.\nPreserve missing values + source times.", fill=GREEN)
    d.arrow([(898, 1162), (898, 1190)])
    d.box(65, 1190, 475, 110, "D  Show the requested data", "Owner cards or developer response JSON.\nDiscard older vehicle / view results.", fill=BLUE)
    d.arrow([(660, 1245), (540, 1245)])
    d.text(40, 1336, "244 fixed catalog entries / 234 source surfaces; catalog breadth is not dispatch authority.", size=17)

    d.text(40, 1401, "4  RECEIVE LIVE UPDATES WHILE THE APP IS IN THE FOREGROUND", size=16, bold=True)
    d.box(40, 1445, 530, 215, "Native WebSocket worker", "Fixed WSS endpoint; verified TLS.\nRequest and admit only 11 reviewed RVMs.\nDrop unrequested RVMs before retention.\nStop when Android pauses the app.\nAfter return, the owner starts updates again.\nNo background collection or notification.", fill=GREEN)
    d.box(630, 1445, 530, 215, "Owner readings + developer topics", "Poll native snapshots through a fixed command.\nMerge only newer source times per field.\nShow valid tire readings; missing stays unavailable.\nEach reading keeps its own reported time.\nNo personal-reading cache on disk.", fill=BLUE)
    d.arrow([(570, 1552), (630, 1552)])
    d.box(40, 1700, 1120, 190, "Disconnect, end or close", "Disconnect account and End session clear the account from memory, stop live updates and try to\ndelete the remembered sign-in. A failed deletion is reported.\nOnly Disconnect account also asks Rivian to end its session; that can fail, for example when offline.\nClose app clears native memory, ends the process and keeps a remembered sign-in.", fill=AMBER)
    d.footer("Never observed: a real account (sign-in, reads, rename, live updates), updates stopping on leaving, remembered sign-in, a physical device.")
    return d.save()


def build_pipeline():
    d = Diagram("android-build-pipeline.png", "Android build and delivery", "One source revision with locked dependencies produces the interface, the native core and a signed APK.", height=1540, kicker=KICKER)
    d.text(40, 162, "1  SHARED SOURCES", size=16, bold=True)
    d.box(40, 205, 335, 240, "Locked dependencies", "Cargo.lock, mobile/Cargo.lock\nui and mobile npm locks\nGradle locks + SHA-256 sums\nPinned Rust and Android plugin\nOfficial Gradle wrapper, pinned;\nCI compares it with Gradle’s\npublished checksums", fill=BLUE)
    d.box(435, 205, 330, 240, "Shared Rust + WASM", "rivian-core, rivian-api,\nrivian-app: same crates as\nthe desktop host.\nWASM validation module.", fill=GREEN)
    d.box(825, 205, 335, 240, "React interface bundle", "Same ui source and build\nas desktop.\nTransport chosen at runtime:\nHTTP on desktop,\nfixed commands on Android.", fill=BLUE)
    d.arrow([(375, 325), (435, 325)])
    d.arrow([(765, 325), (825, 325)])

    d.text(40, 492, "2  ANDROID APP", size=16, bold=True)
    d.box(40, 535, 335, 215, "Mobile host crate", "mobile/ (separate workspace)\nTauri commands + capability\nLinks rivian-app; no Axum\nCross-compiled with the NDK:\narm64-v8a, armeabi-v7a,\nx86_64", fill=GREEN)
    d.box(435, 535, 330, 215, "Android project", "mobile/gen/android\nKotlin shell: launch mode,\nclose, restart.\nPackaged manifest: no\ncleartext traffic, no backup\nor device transfer.", fill=GREEN)
    d.box(825, 535, 335, 215, "Signed APK", "Development channel:\nthrowaway key valid 30 days,\n.dev application ID.\nThere is no unsigned path; in\ndelivered builds a key signs\nonly the channel it names.", fill=AMBER)
    d.arrow([(375, 642), (435, 642)])
    d.arrow([(765, 642), (825, 642)])

    d.text(40, 797, "3  VERIFY AND DELIVER", size=16, bold=True)
    d.box(40, 840, 530, 265, "Verification", "Mobile command tests on the mock runtime\nLock parity for shared dependencies\nThird-party notices checked against the locks\nBuilt APK read back: one signer certificate,\nversion, and merged manifest against an allowlist\nof permissions, components and flags\nEmulator smoke test of the packaged APK", fill=GREEN)
    d.box(630, 840, 530, 265, "Delivery bundle · CI artifact, kept 7 days", "APK, SHA256SUMS and START-HERE.txt\nBUILD.json: revision, APK SHA-256, signer digest,\nlock checksums, tool versions, ABIs\nSPDX + CycloneDX SBOMs\nThird-party notices + GPLv3 license\nCorresponding source archive\nUploaded only when every check passed", fill=BLUE)
    d.arrow([(570, 972), (630, 972)])
    d.text(40, 1129, "Observed in GitHub Actions: this build on a clean runner; the smoke test on an Android 15 emulator, no account.", size=17)
    d.box(40, 1175, 1120, 115, "Release candidates · none exist, and the Android release workflow has never run", "Design: started by hand in a protected environment; fails before building if a signing input is missing;\nsigns the checksum manifest; publishes nothing. There is no maintainer key yet.", fill=AMBER, dashed=True)
    d.box(40, 1310, 1120, 140, "Nothing is published", "No store upload, tag or release.\nA matching checksum shows only that a file is the one the bundle’s own unsigned list describes.\nOnly a signer certificate whose fingerprint you got another way identifies a publisher.", fill=AMBER, dashed=True)
    d.footer("Never observed: a physical device, a real Rivian account, or a release candidate.")
    return d.save()


def installation():
    d = Diagram("android-installation.png", "Install and start on Android", "You need a GitHub account to download the app. A computer is the practical way to check it.", height=1515, kicker=KICKER)
    d.text(40, 162, "INSTALL", size=16, bold=True)
    d.box(40, 205, 335, 290, "1  Get the bundle", "Sign in to GitHub. Open a\nsuccessful Actions run on the\nmain branch that a push\nstarted, not a pull request’s.\nIf it has an Android artifact\n(kept for 7 days), download it\nand extract the ZIP: APK,\nSTART-HERE.txt, checksums,\nnotices and source.", fill=BLUE)
    d.box(435, 205, 330, 290, "2  Check the file", "On a computer, compare the\nAPK’s SHA-256 with\nSHA256SUMS. Then copy the\nAPK to your device.\nSTART-HERE.txt shows the\nsigner digest; it is a throwaway\nkey and names no publisher.", fill=GREEN)
    d.box(825, 205, 335, 290, "3  Allow this install", "Open the APK on the device.\nAndroid 8 or newer: allow\ninstalls from that one app\n(Files or browser).\nAndroid 7: turn on Unknown\nsources, for all apps.\nOn both: choose Install, then\nturn the permission off again.", fill=AMBER)
    d.arrow([(375, 350), (435, 350)])
    d.arrow([(765, 350), (825, 350)])

    d.text(40, 542, "START", size=16, bold=True)
    d.box(40, 585, 335, 240, "4  Open the app", "My Rivian Data Dev:\nyour Rivian account.\nMy Rivian Data Dev (Sample):\nfictional vehicles, no sign-in.\nNo terminal, browser page\nor launch link.", fill=BLUE)
    d.box(435, 585, 330, 240, "5  Sign in", "Using the Sample entry?\nSkip this step.\nEnter your Rivian email and\npassword; complete verification\nif asked. Passwords are never\nsaved. Remember sign-in is\noptional.", fill=GREEN)
    d.box(825, 585, 335, 240, "6  Use your data", "Choose a vehicle. Overview,\nCharging, Vehicle health and\nLocation. Start live updates\nif you want them; they stop\nwhen you leave the app.\nDeveloper tools are separate.", fill=BLUE)
    d.arrow([(375, 705), (435, 705)])
    d.arrow([(765, 705), (825, 705)])

    d.text(40, 872, "KEEP, UPDATE OR REMOVE", size=16, bold=True)
    d.box(40, 915, 530, 215, "Update", "Android updates the app only if the new APK has\nthe same signing key and no lower version code.\nEach GitHub Actions run makes a new key, so\nuninstall the earlier development build first.\nUninstalling also removes remembered sign-in.\nThere is no store listing or automatic updater.", fill=GREEN)
    d.box(630, 915, 530, 215, "Finish or remove", "Disconnect account and End session try to\nremove a remembered sign-in, and tell you if\nthat fails. Close app keeps it.\nUninstall removes the app and the data it\nstored on the device.", fill=BLUE)
    d.box(40, 1165, 1120, 265, "Limits", "There are only development builds. They identify no publisher and install as a separate app, named “Dev”.\nThere is no release candidate yet, and no published signer digest to compare with.\nNeeds Android 7.0 or newer and Android System WebView 116 or newer.\nIf the app asks for a newer WebView or does not start, update Android System WebView.\nInstalled and opened only on an Android 15 emulator so far, without a Rivian account.\nThis app’s developer is not registered with Google. Google will require that for all apps on certified devices with\nAndroid 8 or newer: announced for 2027, no date for APKs installed by hand. Installing then needs Google’s one-time\nsetup for unverified developers, with a one-day wait, or a computer with adb. (Google’s pages, 2 January 2027)", fill=AMBER, dashed=True)
    d.footer("Not yet tried: these steps by a person, a physical device, a real Rivian account, live updates, remembered sign-in, Google’s developer verification.")
    return d.save()


def render():
    return [context(), dataflow(), build_pipeline(), installation()]


if __name__ == "__main__":
    for path in render():
        print(path.name)
