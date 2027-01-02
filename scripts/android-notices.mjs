import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { main, root } from './lib/process.mjs';
import { collect, noticesIndex, registrySourceDirectory } from './lib/android-notices.mjs';

// node scripts/android-notices.mjs          regenerate the index and retain new notice files
// node scripts/android-notices.mjs --check  fail when the checked-in index is out of date
main(() => {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--check')) throw new Error('Usage: node scripts/android-notices.mjs [--check]');
  const target = path.join(root, 'docs/ANDROID-THIRD-PARTY-NOTICES.md');
  const check = args.includes('--check');
  const index = noticesIndex(collect({
    lockText: readFileSync(path.join(root, 'mobile/Cargo.lock'), 'utf8'),
    registry: registrySourceDirectory(),
    licenseRoot: path.join(root, 'docs/dependency-licenses'),
    write: !check, // Checking never changes the tree.
  }));
  if (check) {
    let current = '';
    try { current = readFileSync(target, 'utf8'); } catch { /* Reported below. */ }
    if (current !== index) throw new Error('docs/ANDROID-THIRD-PARTY-NOTICES.md is out of date. Run: node scripts/android-notices.mjs');
    console.log('Android third-party notices match mobile/Cargo.lock.');
    return;
  }
  writeFileSync(target, index);
  console.log(`Wrote ${path.relative(root, target)}.`);
});
