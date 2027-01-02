# Android owner guide

[Project overview](../README.md) · [Desktop owner guide](OWNER-GUIDE.md) · [Android developer guide](ANDROID-DEVELOPER-GUIDE.md)

**Your vehicles. Your data.** My Rivian Data for Android shows the same views as
the desktop version, in an app on your phone or tablet. Choose your vehicle, then
use **Overview**, **Charging**, **Vehicle health** and **Location**. The app
requests available information directly from Rivian. Developer tools are separate
from the everyday owner views.

This is an unofficial development build. Automated tests have installed it and
opened it on an Android 15 emulator, without a Rivian account. **It has not been
tried on a physical phone or tablet, or with a real Rivian account.** See
[implementation status](STATUS.md) for recorded evidence and the checks that have
not been run.

## What you need

- A phone or tablet with **Android 7.0 or newer**.
- **Android System WebView** (or Chrome) version **116 or newer**. Android uses it
  to show the app's pages. Update it from your app store before you start. On
  Android 7, update Chrome to the newest version offered. The last Chrome for
  Android 7 is 119, which is new enough; a version below 116 is not. The version is
  usually shown under **Settings → Apps**, in the entry for Android System WebView or
  Chrome.
- A GitHub account, to download the app.
- A computer, to check the download before you install it.

The app is not in Google Play or any other app store. You install it yourself from
an APK file; this is called sideloading.

## Install

![Get and check the bundle, allow the install, open the app and sign in](diagrams/android-installation.png)

Nobody has yet followed these steps with this app on a real device. They describe
how Android normally installs an APK, and the wording of its settings varies by
version and manufacturer. See [implementation status](STATUS.md).

1. **Get the bundle.** Sign in to GitHub and open the project's
   [Actions](https://github.com/asanderson/my-rivian-data/actions) page. In the list
   of workflows, choose **Verify My Rivian Data for Android**. Open the newest run
   that has a green check mark, is on the `main` branch **and** was started by a push.
   The list normally says what started each run, such as a pushed commit or a pull
   request.

   **Do not install from a pull request's run** unless you know and trust whoever made
   the change. Anyone can propose a change, its branch can also be called `main`, and
   its download has the same name. A green check mark proves nothing there, because the
   change can alter the checks themselves.

   Under **Artifacts** on the run's page, download
   `my-rivian-data-Android-development`. Artifacts are kept for 7 days. If no recent
   run on `main` has one, there is nothing to download at the moment; the
   [Android developer guide](ANDROID-DEVELOPER-GUIDE.md) explains how to build the
   app from source.

   Extract the ZIP file. It contains:

   | File | Purpose |
   | --- | --- |
   | `my-rivian-data-VERSION-android-development.apk` | The app |
   | `SHA256SUMS` | Checksums of the other files |
   | `START-HERE.txt` | These steps in short form |
   | `BUILD.json` | Which source and tools made this build |
   | `LICENSE`, `THIRD-PARTY-NOTICES.md`, `ANDROID-THIRD-PARTY-NOTICES.md` | The GPLv3 license and third-party notices |
   | `SBOM.cyclonedx.json`, `SBOM.spdx.json` | Lists of the software components used |
   | `source.tar.gz` | The matching source code, with the third-party license texts |

2. **Check the file.** On a computer, open a terminal in the extracted folder.
   Many systems offer this when you right-click the folder; otherwise open a terminal
   and use `cd` with the folder's path. Then run:

   | System | Command |
   | --- | --- |
   | Linux | `sha256sum --check SHA256SUMS` |
   | macOS | `shasum -a 256 -c SHA256SUMS` |
   | Windows PowerShell | `Get-FileHash -Algorithm SHA256 *.apk` |

   On Linux and macOS, every line must end in `OK`. On Windows, compare the result
   with the APK's line in `SHA256SUMS`; capital and small letters count as the same.
   If anything differs, do not install the app. Download the bundle again.

   A matching checksum shows that the APK is the one this bundle's list describes, so
   it was not damaged while downloading. It does not prove who made the
   bundle, or that nobody replaced both the APK and the list. For that you depend on
   downloading from the right run, as in step 1. `START-HERE.txt` and `BUILD.json` also
   give the fingerprint of the certificate that signed the app. A development build is
   signed with a throwaway key, so that fingerprint identifies no publisher.

   Then copy the APK to your device, for example to its **Download** folder over USB.
   The phone usually has to be unlocked and set to file transfer, in the notification
   it shows when connected.

3. **Allow this install.** If an earlier development build is on the device,
   [uninstall it first](#update-or-remove). Open the APK in the device's file app,
   which may be called **Files**, **My Files** or **Downloads**.

   - **Android 8 or newer:** Android asks whether that one app may install unknown
     apps. Choose **Settings**, turn on **Allow from this source** and go back.
   - **Android 7.0 or 7.1:** one switch covers every app. Open **Settings →
     Security**, turn on **Unknown sources**, then open the APK again.

   Choose **Install**. Android or Play Protect may warn about an app it does not
   know. Continue only if the checksum matched and you trust where you got the file.
   If Android refuses because the developer is not verified, see [Google's developer
   verification](#googles-developer-verification).

   **Whether or not the app was installed, turn the permission off again.** On Android
   8 or newer, open **Settings → Apps → Special app access → Install unknown apps**,
   choose the file app and turn off **Allow from this source**. On Android 7, turn off
   **Unknown sources**; while it is on, any app can start an install.

4. **Open the app.** The app has two entries among your apps:

   | Entry | What it opens |
   | --- | --- |
   | **My Rivian Data Dev** | Sign-in for your Rivian account |
   | **My Rivian Data Dev (Sample)** | Fictional vehicles and fixed sample readings; no account |

   Your first screen is **Connect your Rivian account**, or the **Demo R1T** sample
   vehicle. There is no signed release candidate yet. One would be named without
   "Dev" and would install as a separate app.

5. **Sign in**, as described [below](#sign-in-and-privacy). Skip this step for
   sample data.

6. **[Use your data](#use-your-data).**

### Google's developer verification

Google is introducing a rule that apps on certified Android devices with Android 8
or newer must come from developers registered with Google. **This app's developer is
not registered.** By [Google's pages](https://developer.android.com/developer-verification),
read on 2 January 2027, the rule does not yet apply to an APK you install yourself.
Google says it will reach all apps during 2027 and gives no date for this case.

When the rule applies, Android will refuse this APK unless you do one of these:

- First complete Google's one-time setup for installing apps from unverified
  developers. It includes turning on developer mode and a one-day wait. Follow
  Google's own instructions.
- Install the APK from a computer with `adb install`, a command from Google's
  developer tools.

**Both ways lower your device's protection.** Google's setup allows apps from any
unverified developer, not only this one, for 7 days or indefinitely. Choose 7 days
unless you need longer. `adb install` normally needs **USB debugging** turned on in
the phone's developer settings, which lets a computer you approve control the phone.
Turn it off again afterwards. By Google's pages, developer mode need not stay on after
its setup either, so you can turn that off too.

Neither way has been tried with this app on a device where the rule applies. The
project's automated test installs the app with `adb`, but on an emulator where the
rule was not in force.

## Sign in and privacy

Open **My Rivian Data Dev**. Enter your Rivian email address and password, then
choose **Sign in**. If Rivian asks for a verification code, enter it and choose
**Verify and continue**. **Resend verification code** asks Rivian for another code;
requests are limited and do not extend the ten-minute expiry. **Use a different
account** starts over.

Your password is used for sign-in and never saved by the app. Android or your
password manager may separately offer to save it; that choice is yours and is
outside the app. Your Rivian session stays in the app's memory by default. It is
never shown in the app's pages or written to a plain file.

Choose **Remember sign-in on this device** only when you want the app to keep a
reusable session. You can choose it while signing in or later, while connected. The
session is encrypted with a key held by **Android Keystore** and stored in the app's
private storage. The app checks it with Rivian when it starts, including your
account identity and vehicle list. It can expire, and then you sign in again.
Turning the choice off attempts to delete the saved session and keeps you connected.

The app tells Android to leave its data out of cloud backup and device-to-device
transfer, so expect to sign in again on a new phone. If protected storage cannot be
used, the app shows a message and you can still sign in without being remembered.

The app uses one permission you would recognize: network access, to reach Rivian. It
has no permission to use the device's location, contacts, camera or microphone, or
to read your files. The **Location** view shows what Rivian reports for the vehicle.

## Use your data

Use **Vehicle** to choose a vehicle returned for your account. **Refresh data**
requests a new snapshot. Missing values mean that Rivian did not supply usable
data; they do not mean zero, a fault or an unlocked vehicle. The four views are
described in the [desktop owner guide](OWNER-GUIDE.md#overview): battery charge
is not battery health, tire pressure is not a tire-condition assessment, and the
charge limit is a readout, not a control.

### Live updates

Choose **Start live updates** to receive available readings for the selected
vehicle **while the app is open on screen**. When you switch to another app, lock
the screen or go to the home screen, live updates stop. They do not start again by
themselves: choose **Start live updates** when you return. The app does not collect
data in the background and shows no notification.

### Sample data

Open **My Rivian Data Dev (Sample)** to explore **Demo R1T** and **Demo R1S** with
fictional locations and fixed times. Sample mode never accepts Rivian credentials,
reads a remembered sign-in or contacts Rivian. It has no live updates.

The app runs in one mode at a time. If it is still running in the other mode, it
asks **Switch modes?** Choose **Restart** to switch, or **Cancel** to stay where you
are. Restarting closes the current session, but keeps a remembered sign-in.

## Finish, close or leave

| Control | Effect |
| --- | --- |
| **Disconnect account** | Signs the app out of your account, stops live updates, asks Rivian to end the session and attempts to remove a remembered sign-in. You can sign in again without reopening the app |
| **End session** | Closes your workspace, clears the account from the app and attempts to remove a remembered sign-in. It does not contact Rivian. Choose **Open a new session** to continue |
| **Close app** | Clears the app's memory, stops the app and removes it from recent apps. It does not contact Rivian. A remembered sign-in is kept |
| Android **Back** or **Home** | Leaves the app running in the background; live updates stop |

Only **Disconnect account** asks Rivian to end its session, so use it first if that
matters to you. The app signs you out even if the network fails, but then it cannot
guarantee that Rivian ended the session. The app does not tell you whether Rivian
confirmed it. If a remembered sign-in cannot be removed, the app tells you.

A session also ends after one hour without use, or eight hours in total. Time while
the device sleeps counts. Running live updates count as use, so only the eight-hour
limit ends a session while they run. Choose **Open a new session**; a remembered
sign-in is kept and checked again. Without one, you sign in again.

Android may also stop the app in the background to free memory. The next time you
open the app, it starts a new session by itself. It checks a remembered sign-in, or
shows the sign-in form if there is none.

## Update or remove

**Update.** There is no automatic updater. Each GitHub Actions run signs its build
with a new key, and Android updates an app only when the key is the same. So
**uninstall the earlier development build first**, then install the newer one as
above. If you are signed in and want Rivian told, choose **Disconnect account** before
you uninstall. Uninstalling also removes the app's data and any remembered sign-in.
Android also refuses to install a lower version over a higher one. Where [Google's
developer verification](#googles-developer-verification) applies, an app from an
unregistered developer can be updated only while the setting from Google's one-time
setup is on, or with `adb`.

**Remove.** Choose **Disconnect account** first if you are signed in and want Rivian
told. Then open **Settings → Apps → My Rivian Data Dev → Uninstall**. This removes
both entries, the app's data and any remembered sign-in from the device.

## Help

| What you see | What to do |
| --- | --- |
| Android says the app was not installed | Uninstall any earlier development build, check free storage space, then install again. Afterwards, [turn the install permission off (end of step 3)](#install), even if it still fails |
| Android or Play Protect warns about the app | Continue only if the checksum matched and you trust where you got the file. Whether you continue or stop, [turn the install permission off (end of step 3)](#install) afterwards |
| Android refuses to install the app because its developer is not verified | [Turn the install permission off (end of step 3)](#install), then see [Google's developer verification](#googles-developer-verification) |
| The phone blocks every install from outside its app store | A separate protection may be on, such as Samsung's Auto Blocker or Android's Advanced Protection. This has not been seen with this app. Turning it off lowers the phone's protection, so leave it on if you are unsure. If you do turn it off, turn it on again afterwards, and [turn the install permission off (end of step 3)](#install) |
| "This device needs a newer system WebView.", "My Rivian Data has not started.", or the app does not start | Update Android System WebView (or Chrome) from your app store, then open the app again |
| "Switch modes?" | The app is running in the other mode. Choose **Restart** to switch or **Cancel** to stay |
| "Your session has expired. Choose Open a new session to continue." | Choose **Open a new session** |
| "Your Rivian sign-in expired. Sign in again to reconnect." | Sign in again |
| Sign-in or verification fails | Follow the message shown. Resend the code when allowed, or start over after it expires. If Rivian asks for something this app does not offer, use the official Rivian app |
| The sign-in form appears although you chose to be remembered | The saved session may have expired, or Rivian could not be reached. Check your connection, choose **Close app** and open the app again. Do not choose **End session**: it removes the saved sign-in |
| "The protected credential store could not be updated. Try again when it is unlocked." | You can sign in without being remembered. To try again, unlock the device, choose **Close app** and open the app again. If the message keeps returning, uninstall the app and install it again |
| The app could not remove the saved sign-in | Unlock the device and follow the message. Uninstalling the app also removes it |
| Live updates show **Stopped** | Expected after leaving the app. Choose **Start live updates**. If the button says **Stop live updates**, choose it first |
| "The live connection is unavailable. Stop and start updates to retry." | Choose **Stop live updates**, then **Start live updates**, or use **Refresh data** |
| A vehicle or value is missing | Check the account and selected vehicle; a sleeping vehicle may not report new values |
| Values never change in sample mode | Expected: sample readings and times are fixed examples |

## For developers

Open **API explorer** for the fixed reviewed catalog and bounded request and
response JSON, as on desktop. One entry there, renaming a vehicle, sends a real
change to Rivian after you review and confirm it; see the
[desktop owner guide](OWNER-GUIDE.md#for-developers). **About and licenses** at the
bottom of the page shows the version, source revision and third-party notices. See
the [Android developer guide](ANDROID-DEVELOPER-GUIDE.md) to build the app yourself.
