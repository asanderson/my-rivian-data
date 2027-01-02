import { main, run } from './lib/process.mjs';

// Host-side checks for the mobile app. They need no Android SDK. On Linux the
// Tauri crates need WebKitGTK headers: sudo apt-get install libwebkit2gtk-4.1-dev
main(() => {
  run(process.execPath, ['scripts/check-app-version.mjs']);
  // The mobile host embeds ui/dist at compile time, so build it first.
  run(process.execPath, ['scripts/build.mjs', '--ui-only']);
  run('cargo', ['fmt', '--manifest-path', 'mobile/Cargo.toml', '--', '--check']);
  run('cargo', ['clippy', '--manifest-path', 'mobile/Cargo.toml', '--all-targets', '--locked', '--', '-D', 'warnings']);
  run('cargo', ['test', '--manifest-path', 'mobile/Cargo.toml', '--locked']);
  run(process.execPath, ['scripts/check-mobile-lock.mjs']);
  run(process.execPath, ['scripts/check-gradle-wrapper.mjs']);
  // The notices check reads every locked package's published manifest.
  run('cargo', ['fetch', '--manifest-path', 'mobile/Cargo.toml', '--locked']);
  run(process.execPath, ['scripts/android-notices.mjs', '--check']);
  console.log('\nMobile host checks passed on this host. This script does not build an APK or run on a device.');
});
