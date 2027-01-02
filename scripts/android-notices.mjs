import { readFileSync } from 'node:fs';
import path from 'node:path';
import { main, root } from './lib/process.mjs';
import { checkOrWrite, collect, collectNpm, registrySourceDirectories } from './lib/notices.mjs';
import { ANDROID_HINTS as hints, noticesIndex } from './lib/android-notices.mjs';
import { collectMaven, gradleModuleCache } from './lib/maven-notices.mjs';

// node scripts/android-notices.mjs          regenerate the index and retain new notice files
// node scripts/android-notices.mjs --check  fail when the checked-in index is out of date
main(() => {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--check')) throw new Error('Usage: node scripts/android-notices.mjs [--check]');
  const target = path.join(root, 'docs/ANDROID-THIRD-PARTY-NOTICES.md');
  const check = args.includes('--check');
  const licenseRoot = path.join(root, 'docs/dependency-licenses');
  const write = !check; // Checking never changes the tree.
  const index = noticesIndex(
    collect({
      lockText: readFileSync(path.join(root, 'mobile/Cargo.lock'), 'utf8'),
      registries: registrySourceDirectories(undefined, hints), licenseRoot, write, hints,
    }),
    collectNpm({
      lockText: readFileSync(path.join(root, 'mobile/package-lock.json'), 'utf8'),
      modules: path.join(root, 'mobile/node_modules'), licenseRoot, write, hints,
    }),
    collectMaven({
      lockText: readFileSync(path.join(root, 'mobile/gen/android/app/gradle.lockfile'), 'utf8'),
      licenseRoot, write, read: write ? gradleModuleCache(hints) : undefined, hints,
    }));
  checkOrWrite({ target, index, check, hints });
  console.log(check ? 'Android third-party notices match mobile/Cargo.lock, mobile/package-lock.json and the Gradle lock.'
    : `Wrote ${path.relative(root, target)}.`);
});
