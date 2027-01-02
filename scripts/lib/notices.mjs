// What the desktop and Android third-party notices share. License names come
// from each published crate manifest or the npm lock, and license texts from the
// published archive; nothing is invented when a package ships no license file.
//
// `hints` holds the commands that the error messages of one index name:
// `generate`, `fetch` and `install`.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REGISTRY = 'registry+https://github.com/rust-lang/crates.io-index';
const NPM_REGISTRY = 'https://registry.npmjs.org/';
// A notice file by its name: license texts under the usual names or with a
// `.LICENSE` suffix, and third-party notice files. Program source, structured
// data and images are not, whatever they are called, except where the whole name
// is one that license texts are known to have: COPYING.LIB is the LGPL's.
const NOTICE_FILE = /^(licen[cs]e|copying|copyright|notice|authors|unlicense|patents)|\.licen[cs]e$|^third[-_ ]?party([-_ ]?(notices?|licen[cs]es?))?(\.(txt|md|html))?$/i;
const KNOWN_NOTICE = /^copying\.lib$/i;
const SOURCE_FILE = /\.(rs|[cm]?[jt]sx?|c|h|cc|cpp|hpp|s|asm|py|go|java|kt|swift|m|sh|ps1|cmake|a|o|so|dll|dylib|lib|map|wasm|node|class|dex|jar)$/i;
const DATA_FILE = /\.(json[5cl]?|ya?ml|toml|xml|csv|tsv|plist|ini|lock|snap|svg|png|jpe?g|gif|webp|avif|ico|icns|bmp)$/i;
export const isNoticeFile = name => KNOWN_NOTICE.test(name)
  || (NOTICE_FILE.test(name) && !SOURCE_FILE.test(name) && !DATA_FILE.test(name));

/** Records that an npm archive, named by its digest, holds no notice file. */
const NO_NOTICES = 'NO-NOTICE-FILES.json';

/**
 * Relative paths of the files under `directory` that `wanted` accepts by name. A
 * nested `node_modules` holds packages with entries of their own.
 */
export function filesUnder(directory, wanted = () => true, prefix = '') {
  return readdirSync(path.join(directory, prefix), { withFileTypes: true }).flatMap(entry => {
    const relative = path.join(prefix, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : filesUnder(directory, wanted, relative);
    return entry.isFile() && wanted(entry.name) ? [relative] : [];
  });
}

const hasFiles = directory => existsSync(directory) && filesUnder(directory).length > 0;

/**
 * What is retained for an npm package: 'files', 'none' when it is recorded that
 * the archive the lock names holds no notice file, or undefined when nothing is
 * or the record is of another archive.
 */
function npmRetained(destination, integrity) {
  const record = path.join(destination, NO_NOTICES);
  if (!existsSync(record)) return hasFiles(destination) ? 'files' : undefined;
  return JSON.parse(readFileSync(record, 'utf8')).integrity === integrity ? 'none' : undefined;
}

/** By code units, so that every host and locale writes the same index. */
export const byText = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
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
 * name prefix, version and declared license, and is itself optional and limited
 * to some systems or processors. `dev` is the lock's mark for a development
 * dependency.
 */
export function lockedNpmPackages(lockText) {
  const packages = Object.entries(JSON.parse(lockText).packages).filter(([location]) => location !== '').map(([location, entry]) => {
    const name = location.slice(location.lastIndexOf('node_modules/') + 'node_modules/'.length);
    if (!entry.resolved?.startsWith(NPM_REGISTRY)) throw new Error(`Unsupported npm source for ${name}.`);
    return { name, version: entry.version, license: entry.license ?? 'Not declared', dev: entry.dev === true,
      resolved: entry.resolved, integrity: entry.integrity,
      limited: entry.optional === true && (entry.os !== undefined || entry.cpu !== undefined),
      optionals: Object.keys(entry.optionalDependencies ?? {}) };
  });
  return packages.map(({ name, version, license, dev, resolved, integrity, limited }) => ({ name, version, license, dev, resolved, integrity,
    binaryOf: limited && packages.find(tool => tool.optionals.includes(name) && namedAfter(name, tool.name)
      && tool.version === version && tool.license === license)?.name || undefined,
  })).sort(byNameAndVersion);
}

export const npmDirectory = (name, version) => `npm-${name.replace(/^@/, '').replaceAll('/', '-')}-${version}`;

export function declaredLicense(manifestText) {
  const packageTable = manifestText.split(/^\[(?!package\])/m)[0];
  return packageTable.match(/^license = "([^"\n]+)"/m)?.[1]
    ?? (packageTable.match(/^license-file = "([^"\n]+)"/m) ? 'See license file' : 'Not declared');
}

/**
 * Retain a package's published notice files once, keeping their relative paths;
 * returns how many files are kept. An empty directory counts as missing. With
 * `write` false nothing is copied: a package whose notice files are not checked
 * in yet is reported instead.
 */
export function retainNotices(sourceDirectory, destination, write, hints) {
  if (!hasFiles(destination)) {
    const files = filesUnder(sourceDirectory, isNoticeFile);
    if (files.length === 0) return 0;
    if (!write) throw new Error(`Notice files for ${path.basename(destination)} are not checked in. Run: ${hints.generate}`);
    for (const file of files) {
      mkdirSync(path.dirname(path.join(destination, file)), { recursive: true });
      cpSync(path.join(sourceDirectory, file), path.join(destination, file));
    }
  }
  return filesUnder(destination).length;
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

const installed = (directory, version) => {
  const manifest = path.join(directory, 'package.json');
  return existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).version === version;
};

/** The locked packages that need notices and are neither retained nor installed. */
export function npmPackagesToDownload({ lockText, modules, licenseRoot }) {
  return lockedNpmPackages(lockText).filter(({ name, version, integrity, binaryOf }) => !binaryOf
    && !npmRetained(path.join(licenseRoot, npmDirectory(name, version)), integrity) && !installed(path.join(modules, name), version));
}

/**
 * The rows for an npm lock. Checking reads only the lock and the retained files,
 * because `node_modules` holds a different platform binary on every host.
 *
 * Writing reads an installed package or, where `archives` is given, the directory
 * it returns for a package that is not installed. With `allowNone`, a package
 * that publishes no notice file is recorded with its lock digest, so that
 * checking can tell it from one that was never retained; its row has no files.
 */
export function collectNpm({ lockText, modules, licenseRoot, write = true, archives, allowNone = false, hints }) {
  return lockedNpmPackages(lockText).map(entry => {
    const { name, version, license, integrity, binaryOf } = entry;
    const directory = npmDirectory(binaryOf ?? name, version);
    const destination = path.join(licenseRoot, directory);
    const row = { name, version, license, directory, binaryOf };
    if (binaryOf) return row;
    const retained = npmRetained(destination, integrity);
    if (retained === 'files') return row;
    if (retained === 'none' && allowNone) return { ...row, files: 0 };
    if (!write) throw new Error(`Notice files for ${directory} are not checked in. Run: ${hints.generate}`);
    let source = path.join(modules, name);
    if (!installed(source, version)) {
      if (!archives) throw new Error(`npm package ${name} ${version} is not installed. Run: ${hints.install}`);
      source = archives(entry);
      if (!source) throw new Error(`The archive of npm package ${name} ${version} was not downloaded.`);
    }
    const record = path.join(destination, NO_NOTICES);
    rmSync(record, { force: true });
    if (retainNotices(source, destination, write, hints) > 0) return row;
    if (!allowNone) throw new Error(`npm package ${name} ${version} publishes no notice file. Decide how to list it.`);
    mkdirSync(destination, { recursive: true });
    writeFileSync(record, `${JSON.stringify({ package: `${name}@${version}`, integrity }, null, 2)}\n`);
    return { ...row, files: 0 };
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
