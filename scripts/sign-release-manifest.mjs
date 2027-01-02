import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { main, root, run } from './lib/process.mjs';
import { sha256 } from './lib/delivery.mjs';
import { signManifest } from './lib/gpg.mjs';
import { validateCandidateBuilds } from './lib/release.mjs';

main(() => {
  if (!process.env.RIVIAN_RELEASE_GPG_KEY || !process.env.RIVIAN_RELEASE_GPG_PASSPHRASE) throw new Error('Signed release manifest blocked: GPG CI secrets are required.');
  if (process.argv.length !== 3) throw new Error('Use sign-release-manifest.mjs LOCAL_CANDIDATE_DIRECTORY.');
  const directory = path.resolve(root, process.argv[2]);
  const names = readdirSync(directory).sort();
  if (names.some(name => !/^[A-Za-z0-9._-]+$/.test(name))) throw new Error('Unexpected release file names.');
  const revision = run('git', ['rev-parse', 'HEAD'], { capture: true }).trim();
  const builds = names.filter(name => name.endsWith('.BUILD.json')).map(name => JSON.parse(readFileSync(path.join(directory, name), 'utf8')));
  const version = validateCandidateBuilds(builds, revision);
  for (const name of names.filter(file => file.endsWith('.SHA256SUMS'))) {
    for (const line of readFileSync(path.join(directory, name), 'utf8').trim().split('\n')) {
      const match = /^([a-f0-9]{64})  ([A-Za-z0-9._-]+)$/.exec(line);
      if (!match || sha256(path.join(directory, match[2])) !== match[1]) throw new Error('Candidate artifact integrity check failed.');
    }
  }
  const manifest = path.join(directory, 'RELEASE-SHA256SUMS');
  writeFileSync(manifest, names.map(name => `${sha256(path.join(directory, name))}  ${name}\n`).join(''));
  writeFileSync(path.join(directory, 'RELEASE.json'), JSON.stringify({ version, revision, platforms: builds.map(build => `${build.platform}/${build.architecture}`), status: 'signed-candidate-not-published', checksumManifest: 'RELEASE-SHA256SUMS', unsignedNativeLinux: 'Authenticity is provided by the detached checksum-manifest signature.' }, null, 2) + '\n');
  // Include release metadata in the signed checksum manifest too.
  writeFileSync(manifest, readFileSync(manifest, 'utf8') + `${sha256(path.join(directory, 'RELEASE.json'))}  RELEASE.json\n`);
  const fingerprint = signManifest({ manifest, armoredKey: process.env.RIVIAN_RELEASE_GPG_KEY, passphrase: process.env.RIVIAN_RELEASE_GPG_PASSPHRASE,
    publicKeyFile: path.join(directory, 'RELEASE-PUBLIC-KEY.asc') });
  console.log(`Verified signed release candidate; GPG fingerprint ${fingerprint}. No release was created or published.`);
});
