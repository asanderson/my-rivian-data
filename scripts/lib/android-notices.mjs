// The third-party notices index for the two mobile locks.
import { filesLink as files, platformBinaryCell } from './notices.mjs';

export const ANDROID_HINTS = {
  generate: 'node scripts/android-notices.mjs',
  fetch: 'cargo fetch --manifest-path mobile/Cargo.toml --locked',
  install: 'npm ci --prefix mobile',
};

export function noticesIndex(crates, tools) {
  const table = ['| Component | Version | Declared license | Included notices |', '| --- | --- | --- | --- |'];
  return [
    '# Third-party notices for the Android app', '',
    'This index covers every registry package in `mobile/Cargo.lock`, including',
    'target-specific, optional and build dependencies, many of which are not linked',
    'into an APK, and every package in `mobile/package-lock.json`, which locks the',
    'build tool. It does not cover the libraries that Gradle resolves when an APK',
    'is built, such as AndroidX, Material Components and the Kotlin standard',
    'library. An APK can contain them, but they are not locked in this repository',
    'and not listed here yet.', '',
    'The npm packages of the interface are listed in',
    '[the desktop notices](THIRD-PARTY-NOTICES.md); this index does not check that',
    "list against the interface's lock.", '',
    'License names are the terms each package declares in its published manifest or,',
    'for npm packages, in the lock. Notice files are retained under',
    '`dependency-licenses/`. They are verbatim copies from the published archive',
    'or, where `UPSTREAM-SOURCE.json` beside them says so, from the upstream source',
    'it names. A package marked as publishing none has no license, copyright or',
    'notice file at the top level of its archive, and nothing is invented for it.',
    'Project source uses the repository GNU GPLv3 license (`GPL-3.0-only`).', '',
    '## Rust packages', '',
    ...table,
    ...crates.map(row => `| ${row.name} | ${row.version} | ${row.license} | ${row.files > 0 ? files(`${row.name}-${row.version}`) : 'none published in the archive'} |`),
    '',
    '## Build tool (npm packages)', '',
    ...table,
    ...tools.map(row => `| npm: ${row.name} | ${row.version} | ${row.license} | ${row.binaryOf ? platformBinaryCell(row) : files(row.directory)} |`),
    '',
  ].join('\n');
}
