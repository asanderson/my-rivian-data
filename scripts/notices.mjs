import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main, root, run } from './lib/process.mjs';
import { checkOrWrite, npmDirectory, npmPackagesToDownload, registrySourceDirectories } from './lib/notices.mjs';
import { unpackNpmArchive } from './lib/npm-archive.mjs';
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

// Writing only: the notices of packages that are not installed here come from the
// archives that the lock names.
async function downloadArchives(directory) {
  const needed = npmPackagesToDownload({
    lockText: readFileSync(path.join(root, 'ui/package-lock.json'), 'utf8'),
    modules: path.join(root, 'ui/node_modules'), licenseRoot: path.join(root, 'docs/dependency-licenses'),
  });
  const unpacked = new Map();
  for (const entry of needed) {
    const destination = path.join(directory, npmDirectory(entry.name, entry.version));
    console.log(`Downloading ${entry.resolved}`);
    await unpackNpmArchive(entry, destination);
    unpacked.set(`${entry.name}@${entry.version}`, destination);
  }
  return ({ name, version }) => unpacked.get(`${name}@${version}`);
}

main(async () => {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--check')) throw new Error('Usage: node scripts/notices.mjs [--check]');
  const target = path.join(root, 'docs/THIRD-PARTY-NOTICES.md');
  const check = args.includes('--check');
  const write = !check; // Checking never changes the tree.
  const temporary = write ? mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-notices-')) : undefined;
  try {
    const archives = write ? await downloadArchives(temporary) : undefined;
    const index = desktopIndex({ projectRoot: root, registries: registrySourceDirectories(undefined, hints), write, sysroot, archives });
    checkOrWrite({ target, index, check, hints });
  } finally {
    if (temporary) rmSync(temporary, { recursive: true, force: true });
  }
  console.log(check ? 'Third-party notices match Cargo.lock, ui/package-lock.json and the pinned Rust toolchain.'
    : `Wrote ${path.relative(root, target)}.`);
});
