// The one way an APK of this project is built. scripts/android-build.mjs runs it for
// development; scripts/android-package.mjs runs it for the APK it puts into a bundle.
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { requireMatchingChannel, sourceRevision } from './android-signing.mjs';
import { npm, root, run } from './process.mjs';

const RUST_TARGETS = ['aarch64-linux-android', 'armv7-linux-androideabi', 'x86_64-linux-android'];
const TAURI_TARGETS = ['aarch64', 'armv7', 'x86_64'];
const OUTPUTS = path.join(root, 'mobile/gen/android/app/build/outputs/apk/universal/release');

/** What git reports as changed or untracked. Ignored files, such as the generated ones, do not count. */
export const treeChanges = () => run('git', ['status', '--porcelain', '--untracked-files=normal'], { capture: true }).trim();
export const headRevision = () => run('git', ['rev-parse', 'HEAD'], { capture: true }).trim();

/** Builds the signed universal APK. Returns its path and the revision stamped into it. */
export function buildApk(channel) {
  for (const name of ['JAVA_HOME', 'ANDROID_HOME', 'NDK_HOME']) {
    if (!process.env[name]) throw new Error(`Set ${name} before building. See docs/ANDROID-DEVELOPER-GUIDE.md#prerequisites`);
  }
  // Android installs only signed packages, so there is no unsigned build path.
  const properties = path.join(root, 'mobile/gen/android/keystore.properties');
  if (!existsSync(properties)) {
    throw new Error('mobile/gen/android/keystore.properties is missing. Run node scripts/android-dev-key.mjs for a development build.');
  }
  // A key signs only the channel it names; Gradle checks this again.
  requireMatchingChannel(readFileSync(properties, 'utf8'), channel);
  // Read before the build starts.
  const revision = sourceRevision({ revision: headRevision(), changes: treeChanges(), channel });
  // Another Gradle command may have put an APK here. Without it, only this build's can be found below.
  rmSync(OUTPUTS, { recursive: true, force: true });
  run('rustup', ['target', 'add', ...RUST_TARGETS]);
  npm(['ci', '--prefix', 'mobile']);
  run(process.execPath, ['scripts/build.mjs', '--ui-only']);
  run(process.execPath, ['scripts/check-mobile-lock.mjs']);
  // Fails when mobile/Cargo.lock would have to change for this source.
  run('cargo', ['metadata', '--manifest-path', 'mobile/Cargo.toml', '--locked', '--format-version', '1'], { capture: true });
  run(process.execPath, [path.join(root, 'mobile/node_modules/@tauri-apps/cli/tauri.js'), 'android', 'build', '--apk', '--target', ...TAURI_TARGETS, '--ci'], {
    cwd: path.join(root, 'mobile'),
    env: { RIVIAN_SOURCE_REVISION: revision, RIVIAN_ANDROID_CHANNEL: channel },
  });
  if (run('git', ['status', '--porcelain', '--', 'mobile/Cargo.lock'], { capture: true }).trim()) {
    throw new Error('The build changed mobile/Cargo.lock. Commit the lock and rebuild.');
  }
  const built = existsSync(OUTPUTS) ? readdirSync(OUTPUTS).filter(name => name.endsWith('.apk')) : [];
  if (built.length !== 1 || built[0].endsWith('-unsigned.apk')) throw new Error(`Expected the build to make exactly one signed APK in ${OUTPUTS}, found: ${built.join(', ') || 'none'}.`);
  return { apk: path.join(OUTPUTS, built[0]), revision };
}
