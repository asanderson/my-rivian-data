// Third-party notices for the mobile lock. License names come from each
// published crate manifest and license texts from the published archive;
// nothing is invented when a crate ships no license file.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REGISTRY = 'registry+https://github.com/rust-lang/crates.io-index';
const NOTICE_FILE = /^(licen[cs]e|copying|copyright|notice|authors|unlicense|patents)/i;

export function lockedRegistryPackages(lockText) {
  const packages = [];
  for (const block of lockText.split('[[package]]').slice(1)) {
    const field = key => block.match(new RegExp(`^${key} = "([^"\\n]+)"`, 'm'))?.[1];
    const name = field('name'), version = field('version'), source = field('source');
    if (!source) continue; // Project crates are covered by the repository license.
    if (source !== REGISTRY) throw new Error(`Unsupported Cargo source for ${name}.`);
    packages.push({ name, version });
  }
  return packages.sort((left, right) => left.name.localeCompare(right.name) || left.version.localeCompare(right.version));
}

export function registrySourceDirectory(cargoHome = process.env.CARGO_HOME ?? path.join(os.homedir(), '.cargo')) {
  const base = path.join(cargoHome, 'registry/src');
  const index = existsSync(base) ? readdirSync(base).find(name => name.startsWith('index.crates.io-')) : undefined;
  if (!index) throw new Error('Cargo registry sources are missing. Run: cargo fetch --manifest-path mobile/Cargo.toml --locked');
  return path.join(base, index);
}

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

export function noticesIndex(rows) {
  return [
    '# Third-party notices for the Android app', '',
    'This index covers every registry package in `mobile/Cargo.lock`, including',
    'target-specific, optional and build dependencies. It is deliberately broader',
    'than the code linked into one APK. License names are the terms each package',
    'declares in its published manifest. License, copyright and notice files are',
    'retained verbatim from the published archives under `dependency-licenses/`;',
    'a package that publishes no such file is marked and nothing is invented for it.',
    'Interface (npm) packages are listed in [the desktop notices](THIRD-PARTY-NOTICES.md).',
    'Project source uses the repository GNU GPLv3 license (`GPL-3.0-only`).', '',
    '| Component | Version | Declared license | Included notices |',
    '| --- | --- | --- | --- |',
    ...rows.map(row => `| ${row.name} | ${row.version} | ${row.license} | ${row.files > 0 ? `[files](dependency-licenses/${row.name}-${row.version}/)` : 'none published in the archive'} |`),
    '',
  ].join('\n');
}

export function collect({ lockText, registry, licenseRoot, write = true }) {
  return lockedRegistryPackages(lockText).map(({ name, version }) => {
    const source = path.join(registry, `${name}-${version}`);
    if (!existsSync(source)) throw new Error(`Missing registry source for ${name} ${version}. Run: cargo fetch --manifest-path mobile/Cargo.toml --locked`);
    return { name, version,
      license: declaredLicense(readFileSync(path.join(source, 'Cargo.toml'), 'utf8')),
      files: retainNotices(source, path.join(licenseRoot, `${name}-${version}`), write) };
  });
}
