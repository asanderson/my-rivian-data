import path from 'node:path';
import { main, root, run } from './lib/process.mjs';
import { checkOrWrite, registrySourceDirectories } from './lib/notices.mjs';
import { DESKTOP_HINTS as hints, desktopIndex } from './lib/desktop-notices.mjs';
import { pinnedToolchain } from './lib/toolchain-pin.mjs';

// node scripts/notices.mjs          regenerate the index and retain new notice files
// node scripts/notices.mjs --check  fail when the checked-in index is out of date
function sysroot() {
  const version = pinnedToolchain(root);
  const installed = run('rustc', ['--version'], { capture: true });
  if (!installed.startsWith(`rustc ${version} `)) {
    throw new Error(`The library notices must come from Rust ${version}, but rustc is: ${installed.trim()}`);
  }
  return run('rustc', ['--print', 'sysroot'], { capture: true }).trim();
}

main(() => {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--check')) throw new Error('Usage: node scripts/notices.mjs [--check]');
  const target = path.join(root, 'docs/THIRD-PARTY-NOTICES.md');
  const check = args.includes('--check');
  const write = !check; // Checking never changes the tree.
  const index = desktopIndex({ projectRoot: root, registries: registrySourceDirectories(undefined, hints), write, sysroot });
  checkOrWrite({ target, index, check, hints });
  console.log(check ? 'Third-party notices match Cargo.lock, ui/package-lock.json and the pinned Rust toolchain.'
    : `Wrote ${path.relative(root, target)}.`);
});
