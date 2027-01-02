// Notices for the libraries that Gradle puts into the APK. The lock file says
// which modules those are. Writing reads each module's POM and artifact from the
// Gradle module cache; checking reads the lock file and the retained directories
// only. License names come from the POMs and license texts from the artifacts;
// nothing is invented when a module states or ships none.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { byText, filesUnder, isNoticeFile } from './notices.mjs';
import { zipFiles } from './zip.mjs';

export const RUNTIME_CLASSPATH = 'universalReleaseRuntimeClasspath';
/** What the POM declares, and which files the artifact held, with their SHA-256. */
const RECORD = 'POM-LICENSES.json';
/** An AAR holds JARs, and a JAR may hold others. */
const MAX_NESTED_JARS = 3;

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** The modules that a Gradle lock file places on a configuration. */
export function lockedModules(lockText, configuration = RUNTIME_CLASSPATH) {
  const modules = [];
  for (const line of lockText.split(/\r?\n/)) {
    if (line === '' || line.startsWith('#') || line.startsWith('empty=')) continue;
    const [, group, artifact, version, configurations] = line.match(/^([\w.-]+):([\w.-]+):([\w.+-]+)=(\S+)$/) ?? [];
    if (!group) throw new Error(`Unreadable line in the Gradle lock file: ${line.slice(0, 120)}`);
    if (configurations.split(',').includes(configuration)) modules.push({ group, artifact, version });
  }
  if (modules.length === 0) throw new Error(`The Gradle lock file places no module on ${configuration}.`);
  return modules.sort((left, right) => byText(`${left.group}:${left.artifact}`, `${right.group}:${right.artifact}`));
}

const coordinates = ({ group, artifact, version }) => `${group}:${artifact}:${version}`;
export const mavenDirectory = ({ group, artifact, version }) => `maven-${group}-${artifact}-${version}`;

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = text => text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, decimal, name) =>
  (name ? ENTITIES[name] ?? all : String.fromCodePoint(Number.parseInt(hex ?? decimal, hex ? 16 : 10))));

/** The elements of an XML document as nested `{ name, text, children }`. */
function parseXml(source) {
  const document = { name: '', text: '', children: [] };
  const open = [document];
  for (const [, cdata, close, name, empty, text] of source.matchAll(/<!--[^]*?-->|<\?[^]*?\?>|<!\[CDATA\[([^]*?)\]\]>|<(\/?)([\w:.-]+)[^>]*?(\/?)>|([^<]+)/g)) {
    if (cdata !== undefined) open.at(-1).text += cdata;
    else if (text !== undefined) open.at(-1).text += decode(text);
    else if (close) {
      if (open.length === 1 || open.pop().name !== name) throw new Error(`unexpected </${name}>`);
    } else if (name) {
      const element = { name, text: '', children: [] };
      open.at(-1).children.push(element);
      if (!empty) open.push(element);
    }
  }
  if (open.length !== 1) throw new Error(`<${open.at(-1).name}> is not closed`);
  return document;
}

/** The licenses, the parent and the packaging that a POM itself states. */
export function readPom(source) {
  const child = (element, name) => element?.children.find(item => item.name === name);
  const text = (element, name) => child(element, name)?.text.trim() || undefined;
  const project = child(parseXml(source), 'project');
  if (!project) throw new Error('it has no <project> element');
  const parent = child(project, 'parent');
  return {
    packaging: text(project, 'packaging') ?? 'jar',
    parent: parent && { group: text(parent, 'groupId'), artifact: text(parent, 'artifactId'), version: text(parent, 'version') },
    licenses: (child(project, 'licenses')?.children ?? []).filter(item => item.name === 'license')
      .map(item => ({ name: text(item, 'name'), url: text(item, 'url') })).filter(item => item.name || item.url),
  };
}

/**
 * License and notice files by their path in an artifact: the names taken from
 * other packages, names such as `FastDoubleParser-LICENSE`, and plain text in a
 * directory named for licenses.
 */
export const isArtifactNotice = file => isNoticeFile(path.posix.basename(file))
  || /[-_](licen[cs]e|notice)s?(\.(txt|md|html))?$/i.test(file)
  || /(^|\/)licen[cs]es?\/([^/]+\/)*([^/.]+|[^/]+\.(txt|md|html))$/i.test(file);

/** The notice files of a JAR or AAR called `file`, and of the JARs inside it. */
export function artifactNotices(archive, file, depth = 0) {
  if (depth > MAX_NESTED_JARS) throw new Error(`${file}: JARs are nested more than ${MAX_NESTED_JARS} deep.`);
  let found;
  try { found = [...zipFiles(archive, name => name.endsWith('.jar') || isArtifactNotice(name))]; } catch (error) {
    throw new Error(`${file}: ${error.message}`, { cause: error });
  }
  return found.flatMap(({ name, body }) => (name.endsWith('.jar')
    ? artifactNotices(body, `${file}!/${name}`, depth + 1).map(inner => ({ ...inner, name: `${name}/${inner.name}` })) : [{ name, body }]));
}

/**
 * The names an artifact of the module can have on a Java runtime classpath, or
 * none when it adds no artifact: a bill of materials, or a module that sends
 * each platform to another module. Gradle module metadata decides where it is
 * published, as it does for Gradle, even if the cache holds more.
 */
function artifactNames({ artifact, version }, pom, metadata) {
  if (metadata) {
    const runtime = JSON.parse(metadata).variants.filter(({ attributes = {} }) => attributes['org.gradle.usage'] === 'java-runtime'
      && attributes['org.gradle.category'] === 'library');
    return runtime.flatMap(variant => variant.files ?? []).map(file => file.name);
  }
  if (pom.packaging === 'pom') return [];
  return ['jar', 'aar'].map(extension => `${artifact}-${version}.${extension}`);
}

/** Reads modules from Gradle's cache of downloaded files. */
export function gradleModuleCache(hints, gradleHome = process.env.GRADLE_USER_HOME || path.join(os.homedir(), '.gradle')) {
  const base = path.join(gradleHome, 'caches/modules-2/files-2.1');
  // Each file is in a directory named by its digest: GROUP/ARTIFACT/VERSION/DIGEST/FILE.
  const files = ({ group, artifact, version }) => {
    const directory = path.join(base, group, artifact, version), found = new Map();
    for (const file of existsSync(directory) ? filesUnder(directory) : []) {
      const name = path.basename(file);
      if (found.has(name)) throw new Error(`The Gradle cache holds two different files ${name} for ${coordinates({ group, artifact, version })}.`);
      found.set(name, path.join(directory, file));
    }
    return found;
  };
  const missing = (module, what) => new Error(`The ${what} of ${coordinates(module)} is not in the Gradle cache. Run: ${hints.libraries}`);
  const pomOf = module => {
    const file = files(module).get(`${module.artifact}-${module.version}.pom`);
    if (!file) throw missing(module, 'POM');
    try { return readPom(readFileSync(file, 'utf8')); } catch (error) {
      throw new Error(`Cannot read the POM of ${coordinates(module)}: ${error.message}.`, { cause: error });
    }
  };
  return module => {
    const cached = files(module), pom = pomOf(module);
    // A POM that declares no license has those of its nearest parent that does.
    let declaring = { module, pom };
    for (let depth = 0; declaring.pom.licenses.length === 0 && declaring.pom.parent; depth += 1) {
      if (depth === 16) throw new Error(`The parent POMs of ${coordinates(module)} do not end.`);
      declaring = { module: declaring.pom.parent, pom: pomOf(declaring.pom.parent) };
    }
    const metadata = cached.get(`${module.artifact}-${module.version}.module`);
    const names = artifactNames(module, pom, metadata && readFileSync(metadata, 'utf8'));
    const artifacts = names.filter((name, index) => cached.has(name) && names.indexOf(name) === index);
    if (names.length > 0 && artifacts.length === 0) throw missing(module, 'artifact');
    const { licenses } = declaring.pom;
    return { licenses, declaredBy: licenses.length > 0 ? coordinates(declaring.module) : null,
      artifacts: artifacts.map(name => ({ name, notices() {
        try { return artifactNotices(readFileSync(cached.get(name)), name); } catch (error) {
          throw new Error(`Cannot read the artifact of ${coordinates(module)}: ${error.message}`, { cause: error });
        }
      } })) };
  };
}

function retain(module, destination, { licenses, declaredBy, artifacts }) {
  rmSync(destination, { recursive: true, force: true });
  const files = new Map();
  for (const artifact of artifacts) {
    for (const { name, body } of artifact.notices()) {
      const segments = name.split('/');
      if (segments.some(part => part === '' || part === '.' || part === '..' || /[\\:]/.test(part))) {
        throw new Error(`${artifact.name} of ${coordinates(module)} has a notice file with an unusable name: ${name}`);
      }
      const target = path.join(destination, ...segments);
      if (files.has(name) && files.get(name) !== sha256(body)) throw new Error(`${coordinates(module)} has two different files ${name}.`);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, body);
      files.set(name, sha256(body));
    }
  }
  mkdirSync(destination, { recursive: true });
  const record = { module: coordinates(module), licenses, declaredBy, artifacts: artifacts.map(item => item.name), 
    noticeFiles: Object.fromEntries([...files].sort(([left], [right]) => byText(left, right))) };
  writeFileSync(path.join(destination, RECORD), `${JSON.stringify(record, null, 2)}\n`);
}

/** The artifacts a module adds to the classpath, as its retained record lists them. */
export const recordedArtifacts = licenseRoot => module =>
  JSON.parse(readFileSync(path.join(licenseRoot, mavenDirectory(module), RECORD), 'utf8')).artifacts;

/**
 * Whether a retained file is the recorded one. Git may have given a text file
 * Windows line ends on checkout, which changes nothing it says.
 */
const unchanged = (bytes, sum) => sha256(bytes) === sum || sha256(Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1')) === sum;

/**
 * The rows for the modules of a lock file. With `write`, `read` returns what the
 * Gradle cache holds for a module that has no record yet.
 */
export function collectMaven({ lockText, licenseRoot, write = true, read, hints }) {
  const directories = new Set();
  return lockedModules(lockText).map(module => {
    const directory = mavenDirectory(module), destination = path.join(licenseRoot, directory), record = path.join(destination, RECORD);
    if (directories.has(directory)) throw new Error(`Two locked modules would share dependency-licenses/${directory}.`);
    directories.add(directory);
    if (!existsSync(record)) {
      if (!write) throw new Error(`Notice files for ${directory} are not checked in. Run: ${hints.generate}`);
      retain(module, destination, read(module));
    }
    const { module: recorded, licenses, declaredBy, artifacts, noticeFiles } = JSON.parse(readFileSync(record, 'utf8'));
    const kept = filesUnder(destination).map(file => file.replaceAll(path.sep, '/'))
      .filter(file => file !== RECORD && !file.endsWith('.DS_Store')).sort(byText);
    if (recorded !== coordinates(module) || JSON.stringify(kept) !== JSON.stringify(Object.keys(noticeFiles))
      || !kept.every(file => unchanged(readFileSync(path.join(destination, file)), noticeFiles[file]))) {
      throw new Error(`The files in dependency-licenses/${directory} are not those its ${RECORD} lists. Remove the directory and run: ${hints.generate}`);
    }
    return { name: `${module.group}:${module.artifact}`, version: module.version, directory, licenses, files: kept.length,
      hasArtifact: artifacts.length > 0, parent: declaredBy === recorded ? undefined : declaredBy ?? undefined };
  });
}
