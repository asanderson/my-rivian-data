"""Planned-design diagrams for the Android app specification.

These describe a design that is not implemented yet. When the app exists, the
implementation plan moves the four functions below into docs/diagrams/android.py
and renders them with the ordinary documentation header.

Render from the repository root (Python with Pillow, DejaVu Sans or Arial):

    python docs/superpowers/specs/2027-01-01-android-app-design/render.py
"""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / "diagrams"))

from drawing import Diagram as BaseDiagram, GREEN, BLUE, AMBER, MUTED, PAPER  # noqa: E402

KICKER = "MY RIVIAN DATA  /  PHASE 2  ·  ANDROID  ·  PLANNED DESIGN, NOT IMPLEMENTED"


class Diagram(BaseDiagram):
    """The shared renderer with a planned-design header, saved beside this file."""

    def __init__(self, filename, title, subtitle, height, kicker=KICKER):
        super().__init__(filename, title, subtitle, height=height)
        self.draw.rectangle((0, 0, self.width * 2, 56 * 2), fill=PAPER)
        self.text(40, 30, kicker, size=14, color=MUTED)

    def save(self):
        destination = HERE / self.filename
        temporary = destination.with_suffix(".png.tmp")
        self.image.save(temporary, format="PNG", optimize=True)
        temporary.replace(destination)
        return destination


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
    d.footer("Planned design. Unverified: real accounts and vehicles, physical devices, release signing, independent acceptance.")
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
    d.footer("Planned design. Unverified: real-account reads / telemetry / rename, physical devices, signing, acceptance.")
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
    d.footer("Planned design. Unverified until recorded in STATUS.md: CI execution, device installation, release signing.")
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
    d.footer("Planned design. Sideload only. Google Play, F-Droid and automatic updates are not provided.")
    return d.save()


def render():
    return [context(), dataflow(), build_pipeline(), installation()]


if __name__ == "__main__":
    for path in render():
        print(path.name)
