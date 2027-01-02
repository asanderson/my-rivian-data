import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { KEYSTORE_INPUTS, RELEASE_INPUTS } from '../lib/android-release.mjs';
import { root } from '../lib/process.mjs';

// No workflow run can prove these rules before the file is on the default branch, and a run
// that passes would not show that one of them was lost. So they are checked in the text.
const read = name => readFileSync(path.join(root, '.github/workflows', name), 'utf8').replaceAll('\r\n', '\n');
const release = read('android-release.yml'), development = read('android.yml');

const withoutComments = text => text.split('\n').filter(line => !/^\s*#/.test(line)).join('\n');
/** The parts of `text` that begin with a line matching `start`. */
const blocks = (text, start) => text.split(new RegExp(`^(?=${start})`, 'm')).filter(block => new RegExp(`^${start}`, 'm').test(block)).map(block => block.trimEnd());
const jobsOf = text => Object.fromEntries(blocks(withoutComments(text).split(/^jobs:\n/m)[1] ?? '', ' {2}[\\w-]+:$').map(job => [job.match(/^ {2}([\w-]+):/)[1], job]));
const stepsOf = job => blocks(job ?? '', ' {6}- ');
const runs = (step, command) => step.includes(`run: ${command}`);
const DEVELOPMENT_ONLY = [/android-dev-key\.mjs/, /android-package\.mjs/, /name: my-rivian-data-Android-development/];
const SECRETS = [
  ['node scripts/android-release-preflight.mjs', RELEASE_INPUTS],
  ['node scripts/android-release-key.mjs "$RUNNER_TEMP"', KEYSTORE_INPUTS],
  ['node scripts/android-package.mjs', ['RIVIAN_ANDROID_CERT_SHA256']],
  ['node scripts/sign-android-manifest.mjs dist/android', ['RIVIAN_ANDROID_CERT_SHA256', 'RIVIAN_RELEASE_GPG_KEY', 'RIVIAN_RELEASE_GPG_PASSPHRASE']],
];

function problemsOf(text) {
  const problems = [], need = (condition, problem) => { if (!condition) problems.push(problem); };
  const plain = withoutComments(text), jobs = jobsOf(text), lines = plain.split('\n');
  const head = plain.split(/^jobs:\n/m)[0];
  need(/^on:\n {2}workflow_dispatch:\n(?=\n|\S)/m.test(head) && (plain.match(/^on:/gm) ?? []).length === 1, 'trigger');
  need(/^permissions:\n {2}contents: read\n(?=\n|\S)/m.test(head) && (plain.match(/permissions:/g) ?? []).length === 1, 'permissions');
  need(/^concurrency:\n {2}group: android-release\n {2}cancel-in-progress: false\n/m.test(head), 'concurrency');
  need(/^env:\n(?: {2}.*\n)* {2}RIVIAN_DEFAULT_BRANCH: \$\{\{ github\.event\.repository\.default_branch \}\}\n/m.test(head), 'default branch');
  need(Object.keys(jobs).join() === 'signing-preflight,candidate', 'jobs');
  for (const job of Object.values(jobs)) need(/^ {4}environment: android-release$/m.test(job), 'environment');
  need(/^ {4}needs: signing-preflight$/m.test(jobs.candidate ?? ''), 'needs');
  need(/^ {4}env:\n {6}RIVIAN_ANDROID_CHANNEL: release$/m.test(jobs.candidate ?? ''), 'channel');

  const pins = new Map([...development.matchAll(/uses: ([^@\s]+)(@.*)$/gm)].map(match => [match[1], match[2]]));
  for (const [, action, pin] of plain.matchAll(/uses:\s*([^@\s]+)(.*)$/gm)) {
    need(/^@[0-9a-f]{40} # v\d/.test(pin) && pins.get(action) === pin, `pin of ${action}`);
  }

  // Secrets and other expressions reach a step through env only, and only the steps listed above.
  const steps = Object.values(jobs).flatMap(stepsOf);
  for (const step of steps) {
    const body = step.match(/^(?: {6}- | {8})run:[^]*?(?=^ {8}\S|(?![^]))/m)?.[0] ?? '';
    need(!body.includes('${{'), 'expression in a run body');
    const given = [...step.matchAll(/^ {10}(\w+): \$\{\{ secrets\.(\w+) \}\}$/gm)].map(match => (match[1] === match[2] ? match[1] : 'renamed'));
    const allowed = SECRETS.find(([command]) => runs(step, command))?.[1] ?? [];
    need(given.join() === allowed.join(), `secrets of ${step.split('\n')[0].trim()}`);
  }
  const secretLines = lines.filter(line => /\bsecrets\b/.test(line));
  need(secretLines.every(line => /^ {10}(\w+): \$\{\{ secrets\.\1 \}\}$/.test(line)), 'secret outside a step env');

  const candidate = stepsOf(jobs.candidate), at = command => candidate.findIndex(step => runs(step, command));
  const preflight = stepsOf(jobs['signing-preflight']);
  need(preflight.length === 3 && runs(preflight[2], SECRETS[0][0]) && preflight.every(step => !/^ {8}if:/m.test(step)), 'preflight job');
  const removal = candidate.findIndex(step => step.includes('          rm -rf "$RUNNER_TEMP/my-rivian-data-release.jks" mobile/gen/android/keystore.properties mobile/gen/android/.gradle/configuration-cache\n          pkill -f GradleDaemon'));
  const order = [at(SECRETS[0][0]), at('node scripts/setup.mjs'), at('node scripts/check-gradle-wrapper.mjs --online'), at(SECRETS[1][0]), at(SECRETS[2][0]), removal,
    at('node scripts/android-smoke.mjs --start-emulator'), at(SECRETS[3][0]), candidate.length - 1];
  need(order.every((place, index) => place > (order[index - 1] ?? -1)), 'step order');
  need(removal === at(SECRETS[2][0]) + 1, 'removal directly after packaging');
  need(removal >= 0 && /^ {8}if: always\(\)$/m.test(candidate[removal]), 'removal on every path');

  // A step without a condition runs only when every step before it passed.
  const conditions = candidate.flatMap((step, index) => (/^(?: {6}- | {8})if:/m.test(step) ? [index] : []));
  const diagnostics = candidate.findIndex(step => step.includes('name: android-smoke-diagnostics'));
  need(conditions.join() === [removal, diagnostics].join(), 'conditions');
  need(!/^ {4}if:/m.test(plain) && !plain.includes('continue-on-error'), 'conditions');

  const last = candidate.at(-1) ?? '';
  need(last.includes('uses: actions/upload-artifact@') && last.includes('          name: verified-signed-android-release-candidate\n          path: dist/android/*\n          if-no-files-found: error\n          retention-days: 7'), 'final upload');
  need((plain.match(/uses: actions\/upload-artifact@/g) ?? []).length === 2, 'one upload besides the diagnostics');
  need(!/\bgh (?:release|api)\b|git (?:push|tag)|softprops|deploy/i.test(plain), 'publication');

  // Otherwise this is the development workflow: the same steps, in the same order.
  const shared = stepsOf(jobsOf(development).android).filter(step => !DEVELOPMENT_ONLY.some(pattern => pattern.test(step)));
  const places = shared.map(step => candidate.indexOf(step));
  need(places.every((place, index) => place > (places[index - 1] ?? -1)), 'steps of the development workflow');
  need(candidate.length === shared.length + 6, 'number of steps');
  return [...new Set(problems)];
}

test('the release workflow fails closed', () => assert.deepEqual(problemsOf(release), []));

test('a release workflow that lost one of its rules is noticed', () => {
  const change = (from, to) => {
    assert.ok(release.includes(from), `the workflow has no ${JSON.stringify(from)}`);
    return release.replace(from, () => to);
  };
  /** Moves the candidate step that holds `mark` before or after the one that holds `target`. */
  const move = (mark, target, after = false) => {
    const start = release.indexOf('\n  candidate:'), steps = blocks(release.slice(start), ' {6}- '), head = release.slice(0, start) + release.slice(start).split(/^(?= {6}- )/m)[0];
    const [moved] = steps.splice(steps.findIndex(step => step.includes(mark)), 1);
    steps.splice(steps.findIndex(step => step.includes(target)) + (after ? 1 : 0), 0, moved);
    return `${head}${steps.join('\n')}\n`;
  };
  const removal = 'Remove the signing key', smoke = 'android-smoke.mjs --start', sign = 'sign-android-manifest.mjs', upload = 'name: verified-signed';
  const cases = {
    trigger: [change('  workflow_dispatch:\n', '  workflow_dispatch:\n  push:\n'), change('  workflow_dispatch:\n', '  schedule:\n    - cron: "0 0 * * *"\n'), change('on:\n', 'on:\n  release:\n')],
    permissions: [change('contents: read', 'contents: write'), change('  contents: read\n', '  contents: read\n  packages: write\n'), change('    needs: signing-preflight\n', '    needs: signing-preflight\n    permissions: write-all\n')],
    concurrency: [change('cancel-in-progress: false', 'cancel-in-progress: true')],
    'default branch': [change('github.event.repository.default_branch', 'github.ref_name')],
    environment: [change('    environment: android-release\n', '')],
    needs: [change('    needs: signing-preflight\n', '')],
    channel: [change('RIVIAN_ANDROID_CHANNEL: release', 'RIVIAN_ANDROID_CHANNEL: development')],
    'pin of actions/checkout': [release.replace(/(actions\/checkout)@\S+ # \S+/, '$1@v7'), release.replace(/(actions\/checkout@)\S+/, `$1${'0'.repeat(40)}`)],
    'expression in a run body': [change('run: node scripts/android-release-preflight.mjs', 'run: node scripts/android-release-preflight.mjs ${{ github.ref }}'),
      change('          rm -rf', '          echo ${{ secrets.RIVIAN_ANDROID_KEY_ALIAS }}\n          rm -rf')],
    'secret outside a step env': [change('  RIVIAN_DEFAULT_BRANCH:', '  ALL: ${{ toJSON(secrets) }}\n  RIVIAN_DEFAULT_BRANCH:')],
    'secrets of - name: Emulator smoke test of the packaged APK': [change('        run: node scripts/android-smoke.mjs', '        env:\n          RIVIAN_RELEASE_GPG_KEY: ${{ secrets.RIVIAN_RELEASE_GPG_KEY }}\n        run: node scripts/android-smoke.mjs')],
    'preflight job': [change('      - name: Require', '      - run: echo first\n      - name: Require')],
    'step order': [move(smoke, sign, true), move(removal, smoke, true), move(sign, smoke), move(upload, sign), change('mobile/gen/android/keystore.properties', ''), change('"$RUNNER_TEMP/my-rivian-data-release.jks"', '')],
    'removal on every path': [change('if: always()', 'if: success()'), change('        if: always()\n', '')],
    'removal directly after packaging': [move(removal, smoke)],
    conditions: [change('        run: node scripts/sign-android-manifest.mjs', '        if: always()\n        run: node scripts/sign-android-manifest.mjs'),
      change('        run: node scripts/android-smoke.mjs', '        continue-on-error: true\n        run: node scripts/android-smoke.mjs')],
    'final upload': [`${release.trimEnd()}\n      - run: echo done\n`, change('path: dist/android/*', 'path: dist/*')],
    publication: [`${release.trimEnd()}\n      - run: gh release create v1\n`],
    'steps of the development workflow': [change('run: node scripts/android-verify.mjs', 'run: echo skipped')],
    'number of steps': [`${release.trimEnd()}\n      - run: echo done\n`],
  };
  for (const [problem, texts] of Object.entries(cases)) {
    for (const [index, text] of texts.entries()) {
      assert.notEqual(text, release);
      assert.ok(problemsOf(text).includes(problem), `${problem}, case ${index + 1}: found ${problemsOf(text).join('; ') || 'nothing'}`);
    }
  }
  // Without the emulator test nothing may be signed or uploaded.
  const start = release.indexOf('      - name: Emulator smoke test'), end = release.indexOf('      - name: Upload smoke test diagnostics');
  assert.ok(problemsOf(release.slice(0, start) + release.slice(end)).includes('step order'));
});
