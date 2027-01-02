import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { main, root, run } from './lib/process.mjs';
import { sha256 } from './lib/delivery.mjs';
import { createSboms } from './lib/sbom.mjs';
import { androidVersionCode, readSharedVersion } from './lib/app-version.mjs';
import { buildChannel, refuseArguments } from './lib/android-signing.mjs';
import { APACHE_2_0, assertApk, assertNativeBuild, lockedVersion, missingNotices, parseBadging, parseSigners, property, startHere } from './lib/android-delivery.mjs';
import { parseManifest } from './lib/android-manifest.mjs';
import { recordedArtifacts } from './lib/maven-notices.mjs';
import { wrapperPin } from './lib/gradle-wrapper.mjs';

// Checks the APK that scripts/android-build.mjs made and puts it into dist/android
// with its checksums, build facts, SBOMs, notices, license and source. Publishes nothing.

const PREFIX = 'my-rivian-data-source/';
const ANDROID = 'mobile/gen/android';
const NOTICES = ['ANDROID-THIRD-PARTY-NOTICES.md', 'THIRD-PARTY-NOTICES.md'];
const read = file => readFileSync(path.join(root, file), 'utf8');

/** The newest installed build-tools, as the signature check in the workflow uses. */
function buildTools() {
  const base = path.join(process.env.ANDROID_HOME, 'build-tools');
  const version = (existsSync(base) ? readdirSync(base) : []).sort((left, right) => left.localeCompare(right, undefined, { numeric: true })).at(-1);
  if (!version) throw new Error('Cannot find build-tools in ANDROID_HOME.');
  return { version: property(readFileSync(path.join(base, version, 'source.properties'), 'utf8'), 'Pkg.Revision', 'source.properties of the build-tools'),
    tool: name => path.join(base, version, name) };
}

/** HEAD, if it is the source of everything in the tree. */
function cleanRevision() {
  const changes = run('git', ['status', '--porcelain', '--untracked-files=normal'], { capture: true }).trim();
  if (changes) {
    throw new Error(`The source archive is made from HEAD, so the tree must have no changes:\n${changes}\nCommit them (or remove what does not belong), run node scripts/android-build.mjs again, then run this script.`);
  }
  return run('git', ['rev-parse', 'HEAD'], { capture: true }).trim();
}

main(() => {
  refuseArguments(process.argv.slice(2));
  const channel = buildChannel(process.env.RIVIAN_ANDROID_CHANNEL);
  for (const name of ['JAVA_HOME', 'ANDROID_HOME', 'NDK_HOME']) if (!process.env[name]) throw new Error(`Set ${name} as for the build.`);
  const version = readSharedVersion(root);
  const revision = cleanRevision();
  const outputs = path.join(root, ANDROID, 'app/build/outputs/apk/universal/release');
  const found = existsSync(outputs) ? readdirSync(outputs).filter(name => name.endsWith('.apk')) : [];
  if (found.length !== 1 || found[0].endsWith('-unsigned.apk')) throw new Error('Expected exactly one signed universal release APK. Run node scripts/android-build.mjs first.');

  // The bundle is put together beside its final place and moved there when complete.
  const output = path.join(root, 'dist/android'), staging = path.join(root, 'dist/android.incomplete');
  const inStaging = name => path.join(staging, name);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  try {
    const apk = `my-rivian-data-${version}-android-${channel}.apk`;
    copyFileSync(path.join(outputs, found[0]), inStaging(apk));

    // Every check reads the copy that is delivered.
    const inspect = buildTools(), dump = (...args) => run(inspect.tool('aapt2'), ['dump', ...args], { capture: true });
    const certificate = parseSigners(run(inspect.tool('apksigner'), ['verify', '--print-certs', inStaging(apk)], { capture: true }));
    const facts = assertApk({ channel, version, versionCode: androidVersionCode(version), certificate, expectedCertificate: process.env.RIVIAN_ANDROID_CERT_SHA256,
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
        gradle_app: lock(`${ANDROID}/app/gradle.lockfile`), gradle_plugins: lock(`${ANDROID}/buildscript-gradle.lockfile`),
        gradle_buildsrc: lock(`${ANDROID}/buildSrc/gradle.lockfile`), gradle_buildsrc_plugins: lock(`${ANDROID}/buildSrc/buildscript-gradle.lockfile`),
        gradle_verification_metadata: lock(`${ANDROID}/gradle/verification-metadata.xml`) },
      tools: {
        rust: run('rustc', ['--version'], { capture: true }).trim(), node: process.version, ndk,
        jdk: `${property(jdk, 'JAVA_VERSION', 'JAVA_HOME/release')} (${property(jdk, 'IMPLEMENTOR', 'JAVA_HOME/release')})`,
        build_tools_inspection: inspect.version,
        gradle: wrapperPin(read(`${ANDROID}/gradle/wrapper/gradle-wrapper.properties`)).version,
        android_gradle_plugin: lockedVersion(pluginLock, 'com.android.tools.build:gradle'),
        kotlin_gradle_plugin: lockedVersion(pluginLock, 'org.jetbrains.kotlin:kotlin-gradle-plugin'),
        tauri_cli: toolLock.packages['node_modules/@tauri-apps/cli'].version,
        note: 'ndk matches the note in the native libraries. rust, node, jdk and build_tools_inspection are those of the packaging run; the rest are the locked or pinned versions.',
      },
      ci: process.env.GITHUB_ACTIONS === 'true' ? { repository: process.env.GITHUB_REPOSITORY, workflow: process.env.GITHUB_WORKFLOW, runId: process.env.GITHUB_RUN_ID,
        runner_image: process.env.ImageOS ?? null, runner_image_version: process.env.ImageVersion ?? null } : null,
      reproducibility: 'Clean HEAD and locked dependencies; rebuild required. Byte-for-byte reproducibility is not claimed.',
    }, null, 2) + '\n');
    writeFileSync(inStaging('START-HERE.txt'), startHere({ version, revision, channel, apk, certificate, apacheText }));
    const files = readdirSync(staging).sort();
    writeFileSync(inStaging('SHA256SUMS'), files.map(name => `${sha256(inStaging(name))}  ${name}\n`).join(''));
    if (cleanRevision() !== revision) throw new Error('HEAD changed while packaging. Build and package again.');
    rmSync(output, { recursive: true, force: true });
    renameSync(staging, output);
  } finally { rmSync(staging, { recursive: true, force: true }); }
  console.log(`\nAndroid ${channel} bundle created in ${output}`);
});
