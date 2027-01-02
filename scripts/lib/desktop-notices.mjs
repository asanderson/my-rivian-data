// The third-party notices index for the desktop app: Cargo.lock, the interface's
// npm lock and the Rust standard library of the pinned toolchain.
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { collect, collectNpm, filesLink, platformBinaryCell } from './notices.mjs';
import { pinnedToolchain } from './toolchain-pin.mjs';

export const DESKTOP_HINTS = {
  generate: 'node scripts/notices.mjs',
  fetch: 'cargo fetch --locked',
  install: 'npm ci --prefix ui',
};

const RUST_NOTICES = 'COPYRIGHT-library.html';

/**
 * Retain the library notices of the pinned toolchain once. `sysroot` returns the
 * installed toolchain's directory and is only called to copy from it.
 */
export function collectRustLibrary({ toolchain, licenseRoot, write = true, sysroot }) {
  const directory = `rust-${toolchain}`;
  const destination = path.join(licenseRoot, directory, RUST_NOTICES);
  if (!existsSync(destination)) {
    if (!write) throw new Error(`Notice files for ${directory} are not checked in. Run: ${DESKTOP_HINTS.generate}`);
    const source = path.join(sysroot(), 'share/doc/rust', RUST_NOTICES);
    if (!existsSync(source)) {
      throw new Error(`The Rust ${toolchain} library notices are not installed: ${source} is missing. Run: rustup toolchain install ${toolchain}`);
    }
    mkdirSync(path.dirname(destination), { recursive: true });
    cpSync(source, destination);
  }
  return { version: toolchain, directory };
}

const header = rust => [
  '# Third-party notices', '',
  'This index covers every registry package in `Cargo.lock`, including',
  'target-specific, optional, build and development dependencies, many of which',
  'are not linked into a desktop executable, every package in',
  '`ui/package-lock.json`, and the Rust standard library of the toolchain pinned',
  'in `rust-toolchain.toml`. It does not cover the libraries of the operating',
  'system, or tools that are not locked in this repository, such as Node.js, the',
  'Rust compiler and NSIS, including what NSIS puts into a Windows installer.',
  'Packages that only the Android app locks are listed in',
  '[the Android notices](ANDROID-THIRD-PARTY-NOTICES.md).', '',
  '`scripts/notices.mjs` writes this file, and `node scripts/notices.mjs --check`,',
  'which `scripts/verify.mjs` runs, fails when it does not match what the locks',
  'call for. Do not edit it by hand.', '',
  'License names are the terms each package declares in its published manifest or,',
  'for npm packages, in the lock; for the Rust standard library, they are the terms',
  'its notice file states, and that file lists the exceptions. No license grant is',
  'invented.', '',
  'Notice files are retained under `dependency-licenses/`. Those of packages are',
  'verbatim copies from the published package or, where `UPSTREAM-SOURCE.json`',
  'beside them says so, from the upstream source it names. For a package version',
  'with no directory yet, the generator copies the files of the published package,',
  'at any depth outside a nested `node_modules`, whose names begin with license,',
  'licence, copying, copyright, notice, authors, unlicense or patents or end in',
  '`.LICENSE`, and third-party notice files such as `ThirdPartyNotices.txt` and',
  '`THIRD-PARTY-LICENSE`. Nested files keep their paths, and a file named like',
  'program source is not taken for a notice. An npm package that needs notices of',
  'its own, has none retained and is not installed where the generator runs is',
  'downloaded from the address in `ui/package-lock.json` and checked against the',
  'lock\'s integrity digest before it is unpacked. A directory that already holds',
  'files is left as it is. Directories made before these rules may therefore hold',
  'less, for example only files from the top level, or no third-party notice or',
  'UNLICENSE file that the package publishes. A package marked as publishing none',
  'has no file that these rules take. The Rust library\'s',
  `\`${RUST_NOTICES}\` is a verbatim copy from the installed toolchain,`,
  `retained in \`dependency-licenses/${rust.directory}/\`.`, '',
  'A platform binary of an npm tool is a package that the tool lists as optional,',
  "that is named after it (the tool's name and a hyphen, or the npm scope that",
  "carries the tool's name), that has the same version and declared license, and",
  'that the lock marks optional and limits to some systems or processors. The',
  "binary's row links the tool's files, and the generator retains none for the",
  'binary itself.', '',
  'The npm packages that the lock does not mark as development dependencies are the',
  "interface's runtime dependencies, which are bundled into the page the app",
  'ships. The npm build packages are not distributed as dependency binaries in the',
  'desktop payload; their retained notices are for source-build attribution.',
  '`scripts/package.mjs` puts SBOMs beside the desktop packages it builds, which',
  'record the Cargo archive digests and npm integrity digests from the locks.', '',
  "Project source uses the repository's GNU GPLv3 license (`GPL-3.0-only`); these",
  'notices preserve the separate terms of third-party dependencies. Directories for',
  'versions no longer locked may remain under `dependency-licenses/`, which the',
  'Android notices share; their presence is not a claim that those versions are',
  'part of the current build.', '',
];

// Attribution for the interface facts the client was written from. No lock
// records these sources, so the text is maintained here.
const ATTRIBUTION = [
  '## API research attribution',
  '',
  'The original Rust client, reviewed operation inventory, fixed GraphQL requests',
  'and Parallax decoder were informed by these community-maintained primary sources:',
  '',
  '- [RivDocs at commit 2eb98b4b50b26d9f80a190f65107d4bd9d828cd9](https://github.com/kaedenbrinkman/rivian-api/tree/2eb98b4b50b26d9f80a190f65107d4bd9d828cd9), dated 2026-10-10, including the App API, operation descriptions and RVM/transport catalog.',
  '- [rivian-python-client at commit 7d6028233752cc226faeae35e9d12ce387abb2fe](https://github.com/bretterer/rivian-python-client/tree/7d6028233752cc226faeae35e9d12ce387abb2fe), dated 2026-10-14, including GraphQL interface declarations and reverse-engineered Parallax protobuf field tags, types and units.',
  '- The earlier API adapter review used [rivian-python-client commit 4d15dd88e74cf1a0be0bd23f46565fe89b48af44](https://github.com/bretterer/rivian-python-client/tree/4d15dd88e74cf1a0be0bd23f46565fe89b48af44); it remains part of the original contract provenance.',
  '',
  "The current Python client's pinned [pyproject.toml](https://github.com/bretterer/rivian-python-client/blob/7d6028233752cc226faeae35e9d12ce387abb2fe/pyproject.toml)",
  'declares MIT and lists Brian Retterer, J.R. Gutierrez, Nathan Spencer and Trevor',
  'Mack. Neither reviewed pinned source tree contains a standalone license or',
  'copyright/notice file. No replacement license text or copyright year is invented',
  'for those repositories.',
  '',
  'The repository uses interface facts such as endpoint addresses, operation and',
  'field names, GraphQL selection structure, RVM names, protobuf wire tags and units.',
  'Its Rust transport, bounded protobuf decoding/state merge and synthetic fixtures',
  'are original implementations; no upstream Python runtime implementation,',
  'generated protobuf runtime, actual owner capture or vehicle test fixture is',
  'included. Attribution is to the reviewed contracts and schema facts, and does not',
  'relicense upstream documentation prose or imply Rivian/community endorsement.',
  'See [API coverage and provenance](API-COVERAGE.md) for the exact source snapshot,',
  'known differences and execution restrictions.',
];

/** The index that the project's locks call for. */
export function desktopIndex({ projectRoot, registries, write = true, sysroot, archives }) {
  const read = file => readFileSync(path.join(projectRoot, file), 'utf8');
  const licenseRoot = path.join(projectRoot, 'docs/dependency-licenses');
  const hints = DESKTOP_HINTS;
  const crates = collect({ lockText: read('Cargo.lock'), registries, licenseRoot, write, hints });
  const packages = collectNpm({
    lockText: read('ui/package-lock.json'), modules: path.join(projectRoot, 'ui/node_modules'),
    licenseRoot, write, archives, allowNone: true, hints,
  });
  const rust = collectRustLibrary({ toolchain: pinnedToolchain(projectRoot), licenseRoot, write, sysroot });

  const crateNotices = row => {
    if (row.files === 0) return 'none published in the archive';
    const directory = `${row.name}-${row.version}`;
    const upstream = existsSync(path.join(licenseRoot, directory, 'UPSTREAM-SOURCE.json'));
    return `${filesLink(directory)}${upstream ? ' (upstream/owning-project license with pinned provenance)' : ''}`;
  };
  const npmNotices = row => {
    if (row.files === 0) return 'none published in the archive';
    return row.binaryOf ? platformBinaryCell(row) : filesLink(row.directory);
  };
  return [
    ...header(rust),
    '| Component | Version | Declared license | Included notices |', '| --- | --- | --- | --- |',
    ...crates.map(row => `| ${row.name} | ${row.version} | ${row.license} | ${crateNotices(row)} |`),
    ...packages.map(row => `| npm: ${row.name} | ${row.version} | ${row.license} | ${npmNotices(row)} |`),
    `| Rust standard library | ${rust.version} | Apache-2.0 OR MIT, with the exceptions its notices list | ${filesLink(rust.directory)} |`,
    '',
    ...ATTRIBUTION,
    '',
  ].join('\n');
}
