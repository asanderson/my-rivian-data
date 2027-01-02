import path from 'node:path';
import { existsSync } from 'node:fs';
import { main, npm, root, run } from './lib/process.mjs';
import { requireToolchain } from './lib/toolchain.mjs';

main(() => {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--ui-only')) throw new Error('Usage: node scripts/build.mjs [--ui-only]');
  requireToolchain();
  if (!existsSync(path.join(root, 'ui/node_modules'))) throw new Error('UI dependencies are missing. Run node scripts/setup.mjs first.');
  run('cargo', ['build', '-p', 'rivian-wasm', '--target', 'wasm32-unknown-unknown', '--release', '--locked']);
  run('wasm-bindgen', [
    '--target', 'web', '--out-dir', 'ui/public/wasm', '--out-name', 'rivian_wasm',
    'target/wasm32-unknown-unknown/release/rivian_wasm.wasm',
  ]);
  npm(['run', 'build', '--prefix', 'ui']);
  // The mobile host embeds the same interface bundle and needs no desktop executable.
  if (args.includes('--ui-only')) { console.log('\nInterface bundle: ui/dist'); return; }
  run('cargo', ['build', '-p', 'rivian-host', '--release', '--locked']);
  const executable = path.join(root, 'target/release', process.platform === 'win32' ? 'my-rivian-data.exe' : 'my-rivian-data');
  console.log(`\nSelf-contained application: ${executable}\nRun it to sign in locally, or add --demo to explore fictional data.`);
});
