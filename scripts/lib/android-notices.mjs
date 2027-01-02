// Third-party notices for the two mobile locks. License names come from each
// published crate manifest or the npm lock, and license texts from the published
// archive; nothing is invented when a package ships no license file.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REGISTRY = 'registry+https://github.com/rust-lang/crates.io-index';
const NPM_REGISTRY = 'https://registry.npmjs.org/';
const NOTICE_FILE = /^(licen[cs]e|copying|copyright|notice|authors|unlicense|patents)/i;

/** By code units, so that every host and locale writes the same index. */
const byText = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
const byNameAndVersion = (left, right) => byText(left.name, right.name) || byText(left.version, right.version);

export function lockedRegistryPackages(lockText) {
  const packages = [];
  for (const block of lockText.split('[[package]]').slice(1)) {
    const field = key => block.match(new RegExp(`^${key} = "([^"\\n]+)"`, 'm'))?.[1];
    const name = field('name'), version = field('version'), source = field('source');
    if (!source) continue; // Project crates are covered by the repository license.
    if (source !== REGISTRY) throw new Error(`Unsupported Cargo source for ${name}.`);
    packages.push({ name, version });
  }
  return packages.sort(byNameAndVersion);
}

/** Cargo may keep more than one source directory for the same registry. */
export function registrySourceDirectories(cargoHome = process.env.CARGO_HOME ?? path.join(os.homedir(), '.cargo')) {
  const base = path.join(cargoHome, 'registry/src');
  const names = existsSync(base) ? readdirSync(base).filter(name => name.startsWith('index.crates.io-')) : [];
  if (names.length === 0) throw new Error('Cargo registry sources are missing. Run: cargo fetch --manifest-path mobile/Cargo.toml --locked');
  return names.sort(byText).map(name => path.join(base, name));
}

/**
 * Every package in an npm lock. `binaryOf` names the locked package this one is
 * a platform binary of: that package lists it as optional, and it shares the
 * name prefix, version and declared license.
 */
export function lockedNpmPackages(lockText) {
  const packages = Object.entries(JSON.parse(lockText).packages).filter(([location]) => location !== '').map(([location, entry]) => {
    const name = location.slice(location.lastIndexOf('node_modules/') + 'node_modules/'.length);
    if (!entry.resolved?.startsWith(NPM_REGISTRY)) throw new Error(`Unsupported npm source for ${name}.`);
    return { name, version: entry.version, license: entry.license ?? 'Not declared', platforms: Object.keys(entry.optionalDependencies ?? {}) };
  });
  return packages.map(({ name, version, license }) => ({ name, version, license,
    binaryOf: packages.find(tool => tool.platforms.includes(name) && name.startsWith(`${tool.name}-`)
      && tool.version === version && tool.license === license)?.name,
  })).sort(byNameAndVersion);
}

const npmDirectory = (name, version) => `npm-${name.replace(/^@/, '').replaceAll('/', '-')}-${version}`;

export function declaredLicense(manifestText) {
  const packageTable = manifestText.split(/^\[(?!package\])/m)[0];
  return packageTable.match(/^license = "([^"\n]+)"/m)?.[1]
    ?? (packageTable.match(/^license-file = "([^"\n]+)"/m) ? 'See license file' : 'Not declared');
}

/**
 * Retain a crate's published notice files once; returns how many are kept.
 * With `write` false nothing is copied: a package whose notice files are not
 * checked in yet is reported instead.
 */
export function retainNotices(sourceDirectory, destination, write = true) {
  if (!existsSync(destination)) {
    const files = readdirSync(sourceDirectory, { withFileTypes: true }).filter(entry => entry.isFile() && NOTICE_FILE.test(entry.name));
    if (files.length === 0) return 0;
    if (!write) throw new Error(`Notice files for ${path.basename(destination)} are not checked in. Run: node scripts/android-notices.mjs`);
    mkdirSync(destination, { recursive: true });
    for (const file of files) cpSync(path.join(sourceDirectory, file.name), path.join(destination, file.name));
  }
  return readdirSync(destination).length;
}

export function noticesIndex(crates, tools) {
  const files = directory => `[files](dependency-licenses/${directory}/)`;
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
    ...tools.map(row => `| npm: ${row.name} | ${row.version} | ${row.license} | ${row.binaryOf ? `platform binary of npm: ${row.binaryOf}; that package's ${files(row.directory)} are retained once` : files(row.directory)} |`),
    '',
  ].join('\n');
}

export function collect({ lockText, registries, licenseRoot, write = true }) {
  return lockedRegistryPackages(lockText).map(({ name, version }) => {
    const source = registries.map(registry => path.join(registry, `${name}-${version}`)).find(existsSync);
    if (!source) throw new Error(`Missing registry source for ${name} ${version}. Run: cargo fetch --manifest-path mobile/Cargo.toml --locked`);
    return { name, version,
      license: declaredLicense(readFileSync(path.join(source, 'Cargo.toml'), 'utf8')),
      files: retainNotices(source, path.join(licenseRoot, `${name}-${version}`), write) };
  });
}

/**
 * The rows for an npm lock. Checking reads only the lock and the retained files,
 * because `node_modules` holds a different platform binary on every host.
 */
export function collectNpm({ lockText, modules, licenseRoot, write = true }) {
  return lockedNpmPackages(lockText).map(({ name, version, license, binaryOf }) => {
    const directory = npmDirectory(binaryOf ?? name, version);
    const destination = path.join(licenseRoot, directory);
    if (!binaryOf && !existsSync(destination)) {
      if (!write) throw new Error(`Notice files for ${directory} are not checked in. Run: node scripts/android-notices.mjs`);
      const source = path.join(modules, name), manifest = path.join(source, 'package.json');
      if (!existsSync(manifest) || JSON.parse(readFileSync(manifest, 'utf8')).version !== version) {
        throw new Error(`npm package ${name} ${version} is not installed. Run: npm ci --prefix mobile`);
      }
      if (retainNotices(source, destination) === 0) throw new Error(`npm package ${name} ${version} publishes no notice file. Decide how to list it.`);
    }
    return { name, version, license, directory, binaryOf };
  });
}
