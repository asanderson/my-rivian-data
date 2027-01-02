// The mobile app is a separate Cargo workspace with its own lock file. The
// crates both hosts share must resolve to identical third-party versions, so
// a reviewed desktop dependency is the same code inside the Android app.

export function parseLock(text) {
  const packages = [];
  for (const block of text.split('[[package]]').slice(1)) {
    const name = block.match(/^name = "([^"\n]+)"/m)?.[1];
    const version = block.match(/^version = "([^"\n]+)"/m)?.[1];
    if (!name || !version) throw new Error('Unreadable Cargo lock package entry.');
    const list = block.match(/^dependencies = \[([\s\S]*?)\]/m)?.[1] ?? '';
    const dependencies = [...list.matchAll(/"([^"\n]+)"/g)].map(match => {
      const [dependency, dependencyVersion] = match[1].split(' ');
      return { name: dependency, version: dependencyVersion };
    });
    packages.push({ name, version, dependencies });
  }
  return packages;
}

/** Every package reachable from `root`, as a map of name -> sorted versions. */
export function closure(packages, root) {
  const byName = new Map();
  for (const entry of packages) byName.set(entry.name, [...(byName.get(entry.name) ?? []), entry]);
  const start = byName.get(root);
  if (!start || start.length !== 1) throw new Error(`Cannot find exactly one ${root} package in the lock.`);
  const seen = new Set();
  const queue = [start[0]];
  while (queue.length) {
    const entry = queue.pop();
    const key = `${entry.name}@${entry.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const dependency of entry.dependencies) {
      const candidates = byName.get(dependency.name) ?? [];
      const found = dependency.version ? candidates.find(candidate => candidate.version === dependency.version) : candidates[0];
      if (!found || (!dependency.version && candidates.length !== 1)) throw new Error(`Unresolved lock dependency ${dependency.name} of ${entry.name}.`);
      queue.push(found);
    }
  }
  const versions = new Map();
  for (const key of seen) {
    const [name, version] = [key.slice(0, key.lastIndexOf('@')), key.slice(key.lastIndexOf('@') + 1)];
    versions.set(name, [...(versions.get(name) ?? []), version].sort());
  }
  versions.delete(root);
  return versions;
}

/** Differences between the two locks for everything the shared crate links. */
export function sharedMismatches(desktopLock, mobileLock, root = 'rivian-app') {
  const desktop = closure(parseLock(desktopLock), root);
  const mobile = closure(parseLock(mobileLock), root);
  const mismatches = [];
  for (const [name, versions] of [...desktop].sort(([left], [right]) => left.localeCompare(right))) {
    const other = mobile.get(name);
    // Target-specific packages (for example a desktop credential store) may be
    // absent from the other closure; a present package must match exactly.
    if (other && other.join(',') !== versions.join(',')) mismatches.push({ name, desktop: versions, mobile: other });
  }
  return mismatches;
}
