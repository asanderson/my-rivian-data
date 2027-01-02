// What the desktop and Android third-party notices share. License names come
// from each published crate manifest or the npm lock, and license texts from the
// published archive; nothing is invented when a package ships no license file.
//
// `hints` holds the commands that the error messages of one index name:
// `generate`, `fetch` and `install`.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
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
export function registrySourceDirectories(cargoHome = process.env.CARGO_HOME ?? path.join(os.homedir(), '.cargo'), hints) {
  const base = path.join(cargoHome, 'registry/src');
  const names = existsSync(base) ? readdirSync(base).filter(name => name.startsWith('index.crates.io-')) : [];
  if (names.length === 0) throw new Error(`Cargo registry sources are missing. Run: ${hints.fetch}`);
  return names.sort(byText).map(name => path.join(base, name));
}

/**
 * A platform binary's name begins with its tool's name and a hyphen. An
 * unscoped tool also owns the npm scope that carries its name, which is how
 * `rolldown` and `typescript` name theirs.
 */
const namedAfter = (name, tool) => name.startsWith(`${tool}-`) || (!tool.startsWith('@') && name.startsWith(`@${tool}/`));

/**
 * Every package in an npm lock. `binaryOf` names the locked package this one is
 * a platform binary of: that package lists it as optional, and it shares the
 * name prefix, version and declared license. `dev` is the lock's mark for a
 * development dependency, and `platforms` the systems an optional package is
 * limited to.
 */
export function lockedNpmPackages(lockText) {
  const packages = Object.entries(JSON.parse(lockText).packages).filter(([location]) => location !== '').map(([location, entry]) => {
    const name = location.slice(location.lastIndexOf('node_modules/') + 'node_modules/'.length);
    if (!entry.resolved?.startsWith(NPM_REGISTRY)) throw new Error(`Unsupported npm source for ${name}.`);
    return { name, version: entry.version, license: entry.license ?? 'Not declared', dev: entry.dev === true,
      platforms: entry.optional ? entry.os : undefined, optionals: Object.keys(entry.optionalDependencies ?? {}) };
  });
  return packages.map(({ name, version, license, dev, platforms }) => ({ name, version, license, dev, platforms,
    binaryOf: packages.find(tool => tool.optionals.includes(name) && namedAfter(name, tool.name)
      && tool.version === version && tool.license === license)?.name,
  })).sort(byNameAndVersion);
}

export const npmDirectory = (name, version) => `npm-${name.replace(/^@/, '').replaceAll('/', '-')}-${version}`;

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
export function retainNotices(sourceDirectory, destination, write, hints) {
  if (!existsSync(destination)) {
    const files = readdirSync(sourceDirectory, { withFileTypes: true }).filter(entry => entry.isFile() && NOTICE_FILE.test(entry.name));
    if (files.length === 0) return 0;
    if (!write) throw new Error(`Notice files for ${path.basename(destination)} are not checked in. Run: ${hints.generate}`);
    mkdirSync(destination, { recursive: true });
    for (const file of files) cpSync(path.join(sourceDirectory, file.name), path.join(destination, file.name));
  }
  return readdirSync(destination).length;
}

export function collect({ lockText, registries, licenseRoot, write = true, hints }) {
  return lockedRegistryPackages(lockText).map(({ name, version }) => {
    const source = registries.map(registry => path.join(registry, `${name}-${version}`)).find(existsSync);
    if (!source) throw new Error(`Missing registry source for ${name} ${version}. Run: ${hints.fetch}`);
    return { name, version,
      license: declaredLicense(readFileSync(path.join(source, 'Cargo.toml'), 'utf8')),
      files: retainNotices(source, path.join(licenseRoot, `${name}-${version}`), write, hints) };
  });
}

/**
 * The rows for an npm lock. Checking reads only the lock and the retained files,
 * because `node_modules` holds a different platform binary on every host.
 *
 * With `allowAbsent`, an optional development package limited to certain
 * systems may have no retained files when it is not installed; its row carries
 * `absent`, the systems it is for. Every other package needs notices.
 */
export function collectNpm({ lockText, modules, licenseRoot, write = true, allowAbsent = false, hints }) {
  return lockedNpmPackages(lockText).map(({ name, version, license, dev, platforms, binaryOf }) => {
    const directory = npmDirectory(binaryOf ?? name, version);
    const destination = path.join(licenseRoot, directory);
    const row = { name, version, license, directory, binaryOf };
    if (binaryOf || existsSync(destination)) return row;
    const mayBeAbsent = allowAbsent && dev && platforms !== undefined;
    const source = path.join(modules, name), manifest = path.join(source, 'package.json');
    if (mayBeAbsent && (!write || !existsSync(manifest))) return { ...row, absent: platforms };
    if (!write) throw new Error(`Notice files for ${directory} are not checked in. Run: ${hints.generate}`);
    if (!existsSync(manifest) || JSON.parse(readFileSync(manifest, 'utf8')).version !== version) {
      throw new Error(`npm package ${name} ${version} is not installed. Run: ${hints.install}`);
    }
    if (retainNotices(source, destination, write, hints) === 0) throw new Error(`npm package ${name} ${version} publishes no notice file. Decide how to list it.`);
    return row;
  });
}

export const filesLink = directory => `[files](dependency-licenses/${directory}/)`;

export const platformBinaryCell = row =>
  `platform binary of npm: ${row.binaryOf}; that package's ${filesLink(row.directory)} are retained once`;

/** Compare the checked-in index, or rewrite it. Checking never changes the tree. */
export function checkOrWrite({ target, index, check, hints }) {
  if (!check) return writeFileSync(target, index);
  let current = '';
  try { current = readFileSync(target, 'utf8'); } catch { /* Reported below. */ }
  if (current !== index) throw new Error(`docs/${path.basename(target)} is out of date. Run: ${hints.generate}`);
}
