import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { main, npm, root, run } from './lib/process.mjs';

const RUST_TARGETS = ['aarch64-linux-android', 'armv7-linux-androideabi', 'x86_64-linux-android'];
const TAURI_TARGETS = ['aarch64', 'armv7', 'x86_64'];

main(() => {
  for (const name of ['JAVA_HOME', 'ANDROID_HOME', 'NDK_HOME']) {
    if (!process.env[name]) throw new Error(`Set ${name} before building. See docs/ANDROID-DEVELOPER-GUIDE.md#prerequisites`);
  }
  // Android installs only signed packages, so there is no unsigned build path.
  const properties = path.join(root, 'mobile/gen/android/keystore.properties');
  if (!existsSync(properties)) {
    throw new Error('mobile/gen/android/keystore.properties is missing. Run node scripts/android-dev-key.mjs for a development build.');
  }
  // A key signs only the channel it names; Gradle checks this again.
  const channel = process.env.RIVIAN_ANDROID_CHANNEL ?? 'development';
  const keyChannel = readFileSync(properties, 'utf8').match(/^[ \t]*channel[ \t]*[=:][ \t]*(.*)$/m)?.[1] ?? '(not set)';
  if (keyChannel !== channel) {
    throw new Error(`keystore.properties has channel=${keyChannel}, but this build's channel is ${channel}. They must match.`);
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
    env: { RIVIAN_SOURCE_REVISION: revision, RIVIAN_ANDROID_CHANNEL: channel },
  });
  if (run('git', ['status', '--porcelain', '--', 'mobile/Cargo.lock'], { capture: true }).trim()) {
    throw new Error('The build changed mobile/Cargo.lock. Commit the lock and rebuild.');
  }
  console.log('\nAPK built. Next: node scripts/android-package.mjs');
});
