import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { main, root, run } from './lib/process.mjs';
import { sha256 } from './lib/delivery.mjs';
import { createSboms } from './lib/sbom.mjs';
import { androidVersionCode, readSharedVersion } from './lib/app-version.mjs';
import { buildApk, headRevision, treeChanges } from './lib/android-build.mjs';
import { buildChannel, refuseArguments } from './lib/android-signing.mjs';
import { APACHE_2_0, assertApk, assertNativeBuild, expectedSigner, gradleLockFiles, lockedVersion, missingNotices, parseBadging, parseSigners, property, startHere } from './lib/android-delivery.mjs';
import { parseManifest } from './lib/android-manifest.mjs';
import { recordedArtifacts } from './lib/maven-notices.mjs';
import { wrapperPin } from './lib/gradle-wrapper.mjs';

// Builds the APK from a clean HEAD, checks it and puts it into dist/android with its
// checksums, build facts, SBOMs, notices, license and source. Publishes nothing. It never
// takes an APK that is already there: a clean tree alone does not prove where one came from.

const PREFIX = 'my-rivian-data-source/';
const ANDROID = 'mobile/gen/android';
const NOTICES = ['ANDROID-THIRD-PARTY-NOTICES.md', 'THIRD-PARTY-NOTICES.md'];
const read = file => readFileSync(path.join(root, file), 'utf8');

/** The newest installed build-tools. */
function buildTools() {
  const base = path.join(process.env.ANDROID_HOME, 'build-tools');
  const version = (existsSync(base) ? readdirSync(base) : []).sort((left, right) => left.localeCompare(right, undefined, { numeric: true })).at(-1);
  if (!version) throw new Error('Cannot find build-tools in ANDROID_HOME.');
  return { version: property(readFileSync(path.join(base, version, 'source.properties'), 'utf8'), 'Pkg.Revision', 'source.properties of the build-tools'),
    tool: name => path.join(base, version, name) };
}

/** HEAD, if it is the source of everything in the tree. */
function cleanRevision() {
  const changes = treeChanges();
  if (changes) {
    throw new Error(`The APK and the source archive are made from HEAD, so the tree must have no changes and no untracked files:\n${changes}\nCommit them or remove what does not belong, then run this script again.`);
  }
  return headRevision();
}

/** SHA-256 of every Gradle lock file, by path below the Android project. */
function gradleLocks() {
  const tracked = pattern => run('git', ['ls-files', '--', `:(glob)${ANDROID}/**/${pattern}`], { capture: true }).split('\n').filter(Boolean);
  const scripts = [...tracked('*.gradle.kts'), ...tracked('*.gradle')];
  const below = file => file.slice(ANDROID.length + 1);
  const files = gradleLockFiles(tracked('*.lockfile').map(below), Object.fromEntries(scripts.map(file => [below(file), read(file)])));
  return Object.fromEntries(files.map(file => [file, sha256(path.join(root, ANDROID, file))]));
}

main(() => {
  refuseArguments(process.argv.slice(2));
  const channel = buildChannel(process.env.RIVIAN_ANDROID_CHANNEL);
  const expectedCertificate = expectedSigner(channel, process.env.RIVIAN_ANDROID_CERT_SHA256);
  // An earlier bundle must not outlive a failed run. The new one is put together beside
  // its final place and moved there when complete.
  const output = path.join(root, 'dist/android'), staging = path.join(root, 'dist/android.incomplete');
  const inStaging = name => path.join(staging, name);
  for (const directory of [output, staging]) rmSync(directory, { recursive: true, force: true });
  const revision = cleanRevision();
  const version = readSharedVersion(root), locks = gradleLocks();
  const built = buildApk(channel);
  if (built.revision !== revision || cleanRevision() !== revision) throw new Error('HEAD or the tree changed while building. Run this script again.');

  mkdirSync(staging, { recursive: true });
  try {
    const apk = `my-rivian-data-${version}-android-${channel}.apk`;
    copyFileSync(built.apk, inStaging(apk));

    // Every check reads the copy that is delivered.
    const inspect = buildTools(), dump = (...args) => run(inspect.tool('aapt2'), ['dump', ...args], { capture: true });
    const certificate = parseSigners(run(inspect.tool('apksigner'), ['verify', '--print-certs', inStaging(apk)], { capture: true }));
    const facts = assertApk({ channel, version, versionCode: androidVersionCode(version), certificate, expectedCertificate,
      badging: parseBadging(dump('badging', inStaging(apk))),
      manifest: parseManifest(dump('xmltree', '--file', 'AndroidManifest.xml', inStaging(apk))) });
    const ndk = property(readFileSync(path.join(process.env.NDK_HOME, 'source.properties'), 'utf8'), 'Pkg.Revision', 'NDK_HOME/source.properties');
    assertNativeBuild({ apk: readFileSync(inStaging(apk)), revision, ndk });

    copyFileSync(path.join(root, 'LICENSE'), inStaging('LICENSE'));
    for (const notices of NOTICES) copyFileSync(path.join(root, 'docs', notices), inStaging(notices));
    run('git', ['archive', '--format=tar.gz', `--prefix=${PREFIX}`, `--output=${inStaging('source.tar.gz')}`, revision]);
    const archived = run('tar', ['-tzf', inStaging('source.tar.gz')], { capture: true }).split('\n').filter(Boolean).map(name => name.slice(PREFIX.length));
    for (const notices of NOTICES) {
      const missing = missingNotices(read(`docs/${notices}`), archived);
      if (missing.length > 0) throw new Error(`${notices} links to files that source.tar.gz does not hold: ${missing.join(', ')}`);
    }
    const apacheText = archived.find(name => name.startsWith('docs/dependency-licenses/') && /licen[cs]e/i.test(path.basename(name)) && !name.endsWith('/') && sha256(path.join(root, name)) === APACHE_2_0);
    if (!apacheText) throw new Error('No retained notice file is the unmodified Apache License 2.0, which libraries without a text of their own need.');

    const toolLock = JSON.parse(read('mobile/package-lock.json')), gradleLock = read(`${ANDROID}/app/gradle.lockfile`);
    // The interface's packages keep their paths; the build tool's are marked as not shipped.
    const buildOnly = Object.entries(toolLock.packages).filter(([location]) => location).map(([location, entry]) => [`mobile/${location}`, { ...entry, dev: true }]);
    const sboms = createSboms({ version, revision, cargoLock: read('mobile/Cargo.lock'), notices: read('docs/ANDROID-THIRD-PARTY-NOTICES.md'),
      npmLock: { packages: { ...JSON.parse(read('ui/package-lock.json')).packages, ...Object.fromEntries(buildOnly) } },
      gradle: { lockText: gradleLock, verificationText: read(`${ANDROID}/gradle/verification-metadata.xml`),
        artifactsOf: recordedArtifacts(path.join(root, 'docs/dependency-licenses')) } });
    for (const [format, content] of Object.entries(sboms)) writeFileSync(inStaging(`SBOM.${format}.json`), JSON.stringify(content, null, 2) + '\n');

    const pluginLock = read(`${ANDROID}/buildscript-gradle.lockfile`), jdk = readFileSync(path.join(process.env.JAVA_HOME, 'release'), 'utf8');
    const lock = file => sha256(path.join(root, file));
    writeFileSync(inStaging('BUILD.json'), JSON.stringify({
      version, revision, platform: 'android', channel, apk, sha256: sha256(inStaging(apk)),
      application: { id: facts.applicationId, version_name: facts.versionName, version_code: facts.versionCode, labels: facts.labels,
        min_sdk: facts.minSdk, target_sdk: facts.targetSdk, compile_sdk: facts.compileSdk, abis: facts.abis, debuggable: false },
      signing: { certificate_sha256: certificate,
        publisher: channel === 'release' ? 'Matches the expected release certificate digest supplied to this packaging run' : 'none: development signing key, no publisher identity' },
      source: { file: 'source.tar.gz', sha256: sha256(inStaging('source.tar.gz')) },
      locks: { cargo_mobile: lock('mobile/Cargo.lock'), cargo_desktop: lock('Cargo.lock'), npm_ui: lock('ui/package-lock.json'), npm_mobile: lock('mobile/package-lock.json'),
        gradle: locks, gradle_verification_metadata: lock(`${ANDROID}/gradle/verification-metadata.xml`) },
      tools: {
        rust: run('rustc', ['--version'], { capture: true }).trim(), node: process.version, ndk,
        jdk: `${property(jdk, 'JAVA_VERSION', 'JAVA_HOME/release')} (${property(jdk, 'IMPLEMENTOR', 'JAVA_HOME/release')})`,
        build_tools_inspection: inspect.version,
        gradle: wrapperPin(read(`${ANDROID}/gradle/wrapper/gradle-wrapper.properties`)).version,
        android_gradle_plugin: lockedVersion(pluginLock, 'com.android.tools.build:gradle'),
        kotlin_gradle_plugin: lockedVersion(pluginLock, 'org.jetbrains.kotlin:kotlin-gradle-plugin'),
        tauri_cli: toolLock.packages['node_modules/@tauri-apps/cli'].version,
        note: 'The packaging run built the APK. rust, node, ndk and jdk are those it used, build_tools_inspection read the APK back, and the rest are the locked or pinned versions.',
      },
      ci: process.env.GITHUB_ACTIONS === 'true' ? { repository: process.env.GITHUB_REPOSITORY, workflow: process.env.GITHUB_WORKFLOW, runId: process.env.GITHUB_RUN_ID,
        runner_image: process.env.ImageOS ?? null, runner_image_version: process.env.ImageVersion ?? null } : null,
      reproducibility: 'Built by the packaging run from a clean HEAD with locked dependencies. Byte-for-byte reproducibility is not claimed.',
    }, null, 2) + '\n');
    writeFileSync(inStaging('START-HERE.txt'), startHere({ version, revision, channel, apk, certificate, apacheText }));
    const files = readdirSync(staging).sort();
    writeFileSync(inStaging('SHA256SUMS'), files.map(name => `${sha256(inStaging(name))}  ${name}\n`).join(''));
    if (cleanRevision() !== revision) throw new Error('HEAD changed while packaging. Run this script again.');
    renameSync(staging, output);
    console.log(`\nAPK: ${apk}\nSHA-256: ${sha256(path.join(output, apk))}\nSigner certificate SHA-256: ${certificate}`);
  } finally { rmSync(staging, { recursive: true, force: true }); }
  console.log(`\nAndroid ${channel} bundle created in ${output}`);
});
