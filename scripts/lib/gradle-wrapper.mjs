// The Gradle version that builds the Android app, and the checks that the
// checked-in wrapper downloads and is that version.

/**
 * The SHA-256 sums that Gradle publishes at services.gradle.org/distributions/
 * for `gradle-VERSION-bin.zip` and `gradle-VERSION-wrapper.jar`. To change the
 * version, add its two published values here, run `./gradlew wrapper` with
 * `--gradle-version` and `--gradle-distribution-sha256-sum` in
 * mobile/gen/android, remove the old entry, and review SETTINGS below.
 */
export const GRADLE_SUMS = {
  '9.9.2': {
    distribution: '971fcd7150ca4ba04852c0b2ca0d2d0ab9468e14b03473eab19528809914c76b',
    wrapper: '621008afc4f5d59357fcf06ffa644dd5aade5e091bdc363742710445f73cdaf8',
  },
};

/** What the wrapper task of that version writes besides the address and the sum. */
const SETTINGS = {
  distributionBase: 'GRADLE_USER_HOME',
  distributionPath: 'wrapper/dists',
  networkTimeout: '10000',
  retries: '0',
  retryBackOffMs: '500',
  validateDistributionUrl: 'true',
  zipStoreBase: 'GRADLE_USER_HOME',
  zipStorePath: 'wrapper/dists',
};

const PROPERTIES = 'gradle-wrapper.properties';
const DISTRIBUTIONS = 'https://services.gradle.org/distributions/';
// services.gradle.org answers with a redirect to this address.
const DOWNLOADS = 'https://downloads.gradle.org/distributions/';
const SUM = /^[0-9a-f]{64}$/;

/**
 * The fields of a wrapper properties file. Gradle reads it with Java's
 * `Properties`, which also takes a lone carriage return as a line end, tabs and
 * form feeds as space, `!` comments, other separators, continued lines, escapes
 * and repeated keys. The wrapper task writes none of these, so a file with any of
 * them is refused instead of interpreted. What is left, `#` comments and plain
 * `key=value` lines of printable ASCII, means the same to both.
 */
function properties(text) {
  const unexpected = text.replaceAll('\r\n', '\n').match(/[^\n\x20-\x7e]/)?.[0];
  if (unexpected) {
    const code = unexpected.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
    throw new Error(`${PROPERTIES} holds the character U+${code}, which Gradle's wrapper task does not write.`);
  }
  const fields = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (/^ *(#.*)?$/.test(line)) continue;
    const [, key, value] = line.match(/^([A-Za-z0-9]+)=((?:[^\\]|\\:)*)$/) ?? [];
    if (!key) throw new Error(`${PROPERTIES} has a line that Gradle's wrapper task does not write: ${line}`);
    if (fields.has(key)) throw new Error(`${PROPERTIES} sets ${key} more than once.`);
    fields.set(key, value.replaceAll('\\:', ':'));
  }
  return fields;
}

/**
 * The pinned version and distribution checksum of a wrapper properties file,
 * which must otherwise be what the wrapper task writes.
 */
export function wrapperPin(text) {
  const fields = properties(text);
  const url = fields.get('distributionUrl'), sum = fields.get('distributionSha256Sum');
  if (!url) throw new Error(`${PROPERTIES} has no distributionUrl.`);
  if (!url.startsWith(DISTRIBUTIONS)) throw new Error(`${PROPERTIES} must download from ${DISTRIBUTIONS}, not ${url}.`);
  const version = url.slice(DISTRIBUTIONS.length).match(/^gradle-(\d+\.\d+(?:\.\d+)?)-bin\.zip$/)?.[1];
  if (!version) throw new Error(`${PROPERTIES} must name the -bin.zip of one exact Gradle release, not ${url}.`);
  if (!sum) throw new Error(`${PROPERTIES} has no distributionSha256Sum.`);
  if (!SUM.test(sum)) throw new Error(`distributionSha256Sum in ${PROPERTIES} is not 64 lowercase hexadecimal digits: ${sum}`);
  for (const [key, value] of Object.entries(SETTINGS)) {
    if (fields.get(key) !== value) throw new Error(`${PROPERTIES} must set ${key} to ${value}, not ${fields.get(key) ?? 'leave it out'}.`);
  }
  const extra = [...fields.keys()].filter(key => !['distributionUrl', 'distributionSha256Sum'].includes(key) && !Object.hasOwn(SETTINGS, key));
  if (extra.length > 0) throw new Error(`${PROPERTIES} has fields that Gradle's wrapper task does not write: ${extra.join(', ')}`);
  return { version, distribution: sum };
}

const compare = (label, actual, expected, source) => {
  if (actual !== expected) throw new Error(`${label} is ${actual}, but ${source} is ${expected}.`);
};

/** Compare the checked-in wrapper with the recorded sums; returns its version. */
export function checkWrapper({ propertiesText, jarSum, sums = GRADLE_SUMS }) {
  const { version, distribution } = wrapperPin(propertiesText);
  const recorded = Object.hasOwn(sums, version) && sums[version];
  if (!recorded) throw new Error(`No checksums are recorded for Gradle ${version} in scripts/lib/gradle-wrapper.mjs.`);
  compare(`distributionSha256Sum in ${PROPERTIES}`, distribution, recorded.distribution, `the recorded sum of gradle-${version}-bin.zip`);
  compare('The SHA-256 of gradle-wrapper.jar', jarSum, recorded.wrapper, `the recorded sum of the Gradle ${version} wrapper`);
  return version;
}

async function publishedSum(file, fetch) {
  const get = url => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(60_000) }).catch(error => {
    throw new Error(`Cannot fetch ${url}: ${error.cause?.message ?? error.message}. Behind a proxy, set NODE_USE_ENV_PROXY=1.`, { cause: error });
  });
  let url = `${DISTRIBUTIONS}${file}.sha256`;
  let response = await get(url);
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get('location');
    if (location !== `${DOWNLOADS}${file}.sha256`) throw new Error(`${url} redirects to an unexpected address: ${location}`);
    url = location;
    response = await get(url);
  }
  if (response.status !== 200) throw new Error(`Cannot fetch ${url}: the server answered ${response.status}.`);
  const sum = (await response.text()).trim();
  if (!SUM.test(sum)) throw new Error(`${url} does not hold a SHA-256 sum.`);
  return sum;
}

/** Compare the recorded sums of one version with the ones Gradle publishes. */
export async function checkPublished(version, { fetch = globalThis.fetch, sums = GRADLE_SUMS } = {}) {
  for (const [key, file] of [['distribution', `gradle-${version}-bin.zip`], ['wrapper', `gradle-${version}-wrapper.jar`]]) {
    compare(`The recorded sum of ${file}`, sums[version][key], await publishedSum(file, fetch), 'the one Gradle publishes');
  }
}
