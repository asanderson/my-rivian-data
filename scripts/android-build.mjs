import { existsSync } from 'node:fs';
import path from 'node:path';
import { main, npm, root, run } from './lib/process.mjs';

const RUST_TARGETS = ['aarch64-linux-android', 'armv7-linux-androideabi', 'x86_64-linux-android'];
const TAURI_TARGETS = ['aarch64', 'armv7', 'x86_64'];

main(() => {
  for (const name of ['JAVA_HOME', 'ANDROID_HOME', 'NDK_HOME']) {
    if (!process.env[name]) throw new Error(`Set ${name} before building. See docs/ANDROID-DEVELOPER-GUIDE.md#prerequisites`);
  }
  // Android installs only signed packages, so there is no unsigned build path.
  if (!existsSync(path.join(root, 'mobile/gen/android/keystore.properties'))) {
    throw new Error('mobile/gen/android/keystore.properties is missing. Run node scripts/android-dev-key.mjs for a development build.');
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
    env: { RIVIAN_SOURCE_REVISION: revision, RIVIAN_ANDROID_CHANNEL: process.env.RIVIAN_ANDROID_CHANNEL ?? 'development' },
  });
  if (run('git', ['status', '--porcelain', '--', 'mobile/Cargo.lock'], { capture: true }).trim()) {
    throw new Error('The build changed mobile/Cargo.lock. Commit the lock and rebuild.');
  }
  console.log('\nAPK built. Next: node scripts/android-package.mjs');
});
