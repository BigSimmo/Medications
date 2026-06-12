#!/usr/bin/env node
import { readFileSync } from 'node:fs';

// Extract dependencies from npm package-lock.json (lockfileVersion 3 or 1)
function getNpmDeps(packageLock) {
  const deps = {};
  const packages = packageLock.packages || {};
  for (const pkgPath of Object.keys(packages)) {
    const info = packages[pkgPath];
    if (info && info.name && info.version) {
      deps[info.name] = info.version;
    }
  }
  return deps;
}

// Extract dependencies from pnpm-lock.yaml by reading the packages section keys
function getPnpmDeps(yamlText) {
  const deps = {};
  const lines = yamlText.split(/\r?\n/);
  let inPackages = false;
  for (const line of lines) {
    if (!inPackages) {
      if (line.trim() === 'packages:') {
        inPackages = true;
      }
      continue;
    }
    // break when next top-level section starts (no indent)
    if (/^[^ ].*/.test(line) && !line.startsWith('  ')) {
      break;
    }
    const match = line.match(/^  ['"]?([^:'"]+)['"]?:/);
    if (match) {
      const key = match[1];
      const atIndex = key.lastIndexOf('@');
      if (atIndex > 0) {
        const name = key.slice(0, atIndex);
        const version = key.slice(atIndex + 1);
        deps[name] = version;
      }
    }
  }
  return deps;
}

function main() {
  let pkgLock;
  let pnpmYaml;
  try {
    pkgLock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
    pnpmYaml = readFileSync('pnpm-lock.yaml', 'utf8');
  } catch (err) {
    console.error('[verify-lockfiles] Failed to read lockfiles:', err);
    process.exit(1);
  }

  const npmDeps = getNpmDeps(pkgLock);
  const pnpmDeps = getPnpmDeps(pnpmYaml);

  const mismatches = [];
  for (const [name, version] of Object.entries(npmDeps)) {
    if (pnpmDeps[name] && pnpmDeps[name] !== version) {
      mismatches.push(`${name} (npm: ${version}, pnpm: ${pnpmDeps[name]})`);
    }
  }

  if (mismatches.length > 0) {
    console.error('[verify-lockfiles] Dependency version mismatches detected:');
    for (const msg of mismatches) {
      console.error(`  - ${msg}`);
    }
    console.error('[verify-lockfiles] To resolve, align package versions or regenerate both lockfiles.');
    process.exit(1);
  } else {
    console.log(`[verify-lockfiles] Both lockfiles agree on ${Object.keys(npmDeps).length} packages.`);
  }
}

main();
