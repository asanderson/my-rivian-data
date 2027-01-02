import { readFileSync } from 'node:fs';
import path from 'node:path';
import { main, root } from './lib/process.mjs';
import { sharedMismatches } from './lib/lock-parity.mjs';

main(() => {
  const mismatches = sharedMismatches(
    readFileSync(path.join(root, 'Cargo.lock'), 'utf8'),
    readFileSync(path.join(root, 'mobile/Cargo.lock'), 'utf8'),
  );
  if (mismatches.length) {
    const rows = mismatches.map(row => `  ${row.name}: desktop ${row.desktop.join(', ')} / mobile ${row.mobile.join(', ')}`);
    const single = mismatches.filter(row => row.desktop.length === 1 && row.mobile.length === 1);
    const down = single.map(row => `  cargo update --manifest-path mobile/Cargo.toml -p ${row.name} --precise ${row.desktop[0]}`);
    const up = single.map(row => `  cargo update -p ${row.name} --precise ${row.mobile[0]}`);
    throw new Error([
      'Shared dependencies differ between Cargo.lock and mobile/Cargo.lock:', ...rows,
      'Prefer pinning the mobile lock to the reviewed desktop versions:', ...down,
      'If the mobile dependency tree requires the newer version, raise the desktop lock instead and rerun node scripts/verify.mjs:', ...up,
    ].join('\n'));
  }
  console.log('Shared dependency versions match in Cargo.lock and mobile/Cargo.lock.');
});
