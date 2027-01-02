// The third-party notices index for the two mobile locks and the Gradle lock.
import { filesLink as files, platformBinaryCell } from './notices.mjs';

export const ANDROID_HINTS = {
  generate: 'node scripts/android-notices.mjs',
  fetch: 'cargo fetch --manifest-path mobile/Cargo.toml --locked',
  install: 'npm ci --prefix mobile',
  libraries: 'node scripts/android-build.mjs',
};

// Text from a POM, which could otherwise end a table cell or start a line.
const cell = text => text.replace(/\s+/g, ' ').replaceAll('|', '\\|');

function libraryRow({ name, version, directory, licenses, files: count, hasArtifact, parent }) {
  const declared = licenses.map(license => cell(license.name ?? license.url)).join('; ') || 'Not declared';
  const record = `[POM record](dependency-licenses/${directory}/)`;
  const retained = count > 0 ? files(directory)
    : `${hasArtifact ? 'no license or notice file in the artifact' : 'adds no artifact to this classpath'}; ${record}`;
  return `| maven: ${name} | ${version} | ${declared}${parent ? ` (declared by its parent POM ${parent})` : ''} | ${retained} |`;
}

export function noticesIndex(crates, tools, libraries) {
  const table = ['| Component | Version | Declared license | Included notices |', '| --- | --- | --- | --- |'];
  return [
    '# Third-party notices for the Android app', '',
    'This index covers every registry package in `mobile/Cargo.lock`, including',
    'target-specific, optional and build dependencies, many of which are not linked',
    'into an APK; every package in `mobile/package-lock.json`, which locks the',
    'build tool; and every library that Gradle resolves for the runtime classpath of',
    'the release build, such as AndroidX, Material Components and the Kotlin standard',
    'library, at the versions locked in `mobile/gen/android/app/gradle.lockfile`.', '',
    'An APK does not contain all of those libraries in full: some modules, such as',
    'bills of materials, add no artifact to the classpath, and the release build',
    'removes code it finds unused. Gradle, its plugins and the Android build tools',
    "are not put into the APK and are not listed. Tauri's Android library is compiled",
    "from the `tauri` crate and is covered by that crate's row.", '',
    'The Rust standard library, which the native library in the APK contains, and the',
    'npm packages of the interface are not listed here but in',
    '[the desktop notices](THIRD-PARTY-NOTICES.md), which are generated and checked by',
    '`scripts/notices.mjs`. In a delivery bundle of the app, that file,',
    '`THIRD-PARTY-NOTICES.md`, is next to the APK, and the license and notice texts',
    'that both indexes link to are in the source archive of the bundle, in',
    '`docs/dependency-licenses/`.', '',
    'License names are the terms each package declares in its published manifest or,',
    'for npm packages, in the lock. For a Gradle library they are the names in its',
    'published POM or, where that declares no license, in the nearest parent POM that',
    'does; where none does, the row says `Not declared`.', '',
    'Notice files are retained under `dependency-licenses/`. They are verbatim copies',
    'from the published archive or, where `UPSTREAM-SOURCE.json` beside them says so,',
    'from the upstream source it names. A Rust package marked as publishing none has',
    'no file in its archive that is named like a license, copyright or notice text,',
    'and nothing is invented for it. For every Gradle library, the generator also',
    'writes `POM-LICENSES.json`: the license names and addresses as the POM gives',
    'them, the POM they come from, and the notice files found in the artifact with',
    'their SHA-256. Many of these libraries ship no license text, and their rows say',
    'so.', '',
    'Project source uses the repository GNU GPLv3 license (`GPL-3.0-only`).', '',
    '## Rust packages', '',
    ...table,
    ...crates.map(row => `| ${row.name} | ${row.version} | ${row.license} | ${row.files > 0 ? files(`${row.name}-${row.version}`) : 'none published in the archive'} |`),
    '',
    '## Libraries on the release runtime classpath (Gradle)', '',
    ...table,
    ...libraries.map(libraryRow),
    '',
    '## Build tool (npm packages)', '',
    ...table,
    ...tools.map(row => `| npm: ${row.name} | ${row.version} | ${row.license} | ${row.binaryOf ? platformBinaryCell(row) : files(row.directory)} |`),
    '',
  ].join('\n');
}
