// What a release-channel build needs from the maintainer, and the rules that stop one
// without it. A message names the input and the problem, never any part of a value.
import { existsSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { certificateDigest } from './android-delivery.mjs';

/** Smaller than any key store with a key in it: one with an EC key has about 500 bytes. */
const SMALLEST_KEYSTORE = 400;
const ARMOURED_PRIVATE_KEY = /^\s*-----BEGIN PGP PRIVATE KEY BLOCK-----\r?\n(?:[A-Za-z]+: .*\r?\n)*\r?\n(?:[A-Za-z0-9+/=]+\r?\n)+-----END PGP PRIVATE KEY BLOCK-----\s*$/;

/** The bytes of a base64 text, or undefined. `base64` breaks its output into lines; nothing else may be added. */
function decodeBase64(text) {
  const joined = text.replace(/\r?\n/g, ''), bytes = Buffer.from(joined, 'base64');
  return bytes.toString('base64') === joined ? bytes : undefined;
}

const singleLine = value => (/\p{Cc}/u.test(value) ? 'has a line break or another control character' : undefined);
const SHAPES = {
  RIVIAN_ANDROID_KEYSTORE_BASE64: value => ((decodeBase64(value)?.length ?? 0) < SMALLEST_KEYSTORE ? 'is not the base64 text of a key store' : undefined),
  RIVIAN_ANDROID_KEYSTORE_PASSWORD: singleLine,
  RIVIAN_ANDROID_KEY_ALIAS: singleLine,
  RIVIAN_ANDROID_CERT_SHA256: value => (certificateDigest(value) ? undefined : 'is not a SHA-256 digest: 64 hexadecimal digits, or 32 pairs separated by colons as keytool prints them'),
  RIVIAN_RELEASE_GPG_KEY: value => (ARMOURED_PRIVATE_KEY.test(value) ? undefined : 'is not one ASCII-armoured PGP private key block'),
  RIVIAN_RELEASE_GPG_PASSPHRASE: singleLine,
};

export const RELEASE_INPUTS = Object.keys(SHAPES);
/** The inputs that Gradle signs the APK with. */
export const KEYSTORE_INPUTS = RELEASE_INPUTS.slice(0, 3);

/** One line for each of the named inputs that is missing or malformed in `env`. */
export function releaseInputProblems(env, names = RELEASE_INPUTS) {
  return names.flatMap(name => {
    const problem = env[name] ? SHAPES[name](env[name]) : 'is missing or empty';
    return problem ? [`${name} ${problem}`] : [];
  });
}

/**
 * On GitHub, a release candidate comes only from the default branch. The workflow passes
 * that branch's name on. A branch can change its own copy of the workflow and of this
 * check, so the branch rule of the android-release environment is what protects the secrets.
 */
export function releaseRefProblems(env) {
  if (env.GITHUB_ACTIONS !== 'true') return [];
  const branch = env.RIVIAN_DEFAULT_BRANCH;
  return branch && env.GITHUB_REF === `refs/heads/${branch}` ? [] : ['A release candidate is made only from the default branch. Dispatch the workflow there'];
}

export function refuseProblems(problems) {
  if (problems.length > 0) throw new Error(`Android release signing blocked:\n${problems.map(problem => `  ${problem}`).join('\n')}`);
}

/**
 * keystore.properties for a release key. Gradle reads it with `java.util.Properties`, which
 * takes the bytes as ISO-8859-1 and decodes backslashes, so every character that the format
 * gives a meaning is escaped and the file is plain ASCII.
 */
export function releaseKeyProperties({ storeFile, password, keyAlias }) {
  const lines = Object.entries({ storeFile, password, keyAlias }).map(([key, value]) => {
    if (!value) throw new Error(`The ${key} is empty.`);
    if (singleLine(value)) throw new Error(`The ${key} ${singleLine(value)}.`);
    const escaped = value.replace(/[\\ #!=:]/g, '\\$&').replace(/[^ -~]/g, unit => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`);
    return `${key}=${escaped}`;
  });
  return [...lines, 'channel=release', ''].join('\n');
}

/** Writes the maintainer's keystore into `directory` and points Gradle at it. Returns the keystore's path. */
export function writeReleaseKey({ env, directory, projectRoot }) {
  if (!existsSync(directory) || !statSync(directory).isDirectory()) throw new Error(`${directory} is not an existing directory.`);
  const real = realpathSync(directory), below = path.relative(realpathSync(projectRoot), real);
  if (below !== '..' && !below.startsWith(`..${path.sep}`) && !path.isAbsolute(below)) throw new Error('The keystore must be written outside the repository.');
  refuseProblems(releaseInputProblems(env, KEYSTORE_INPUTS));
  const properties = path.join(projectRoot, 'mobile/gen/android/keystore.properties'), store = path.join(real, 'my-rivian-data-release.jks');
  for (const file of [properties, store]) if (existsSync(file)) throw new Error(`${file} already exists. Not overwriting signing material.`);
  const text = releaseKeyProperties({ storeFile: store, password: env.RIVIAN_ANDROID_KEYSTORE_PASSWORD, keyAlias: env.RIVIAN_ANDROID_KEY_ALIAS });
  const owned = { mode: 0o600, flag: 'wx' };
  writeFileSync(store, decodeBase64(env.RIVIAN_ANDROID_KEYSTORE_BASE64), owned);
  try { writeFileSync(properties, text, owned); } catch (error) {
    rmSync(store, { force: true });
    throw error;
  }
  return store;
}
