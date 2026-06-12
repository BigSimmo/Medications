#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const dependencyFields = ["dependencies", "devDependencies", "optionalDependencies"];

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, "utf8"));
}

function normalizePath(value) {
  return value.replace(/\\/g, "/").replace(/\/package\.json$/, "");
}

function unquoteYamlKey(value) {
  return value.trim().replace(/^['"]|['"]$/g, "");
}

function workspacePackagePaths(rootPackage) {
  return [
    ".",
    ...(rootPackage.workspaces ?? []).filter((workspacePath) => !workspacePath.includes("*")),
  ];
}

function packagePathToLockKey(packagePath) {
  return packagePath === "." ? "" : packagePath;
}

function readManifest(packagePath) {
  const manifestPath = path.join(root, packagePath === "." ? "" : packagePath, "package.json");
  return { packagePath, manifestPath, manifest: readJson(manifestPath) };
}

function collectManifestSpecifiers(manifest) {
  const specifiers = {};
  for (const field of dependencyFields) {
    for (const [name, specifier] of Object.entries(manifest[field] ?? {})) {
      specifiers[name] = String(specifier);
    }
  }
  return specifiers;
}

function collectPackageLockSpecifiers(packageLock, packagePath) {
  const entry = packageLock.packages?.[packagePathToLockKey(packagePath)];
  if (!entry) return undefined;

  const specifiers = {};
  for (const field of dependencyFields) {
    for (const [name, specifier] of Object.entries(entry[field] ?? {})) {
      specifiers[name] = String(specifier);
    }
  }
  return specifiers;
}

function parsePnpmImporters(lockText) {
  const importers = {};
  const lines = lockText.split(/\r?\n/);
  let inImporters = false;
  let currentImporter = "";
  let currentDependency = "";

  for (const line of lines) {
    if (!inImporters) {
      if (line.trim() === "importers:") inImporters = true;
      continue;
    }

    if (/^\S/.test(line)) break;

    const importerMatch = line.match(/^  ([^ ].*):\s*$/);
    if (importerMatch) {
      currentImporter = unquoteYamlKey(importerMatch[1]);
      importers[currentImporter] = {};
      currentDependency = "";
      continue;
    }

    if (!currentImporter) continue;

    const dependencyMatch = line.match(/^      ([^ ].*):\s*$/);
    if (dependencyMatch) {
      currentDependency = unquoteYamlKey(dependencyMatch[1]);
      continue;
    }

    const specifierMatch = line.match(/^        specifier:\s*(.*)$/);
    if (specifierMatch && currentDependency) {
      importers[currentImporter][currentDependency] = unquoteYamlKey(specifierMatch[1]);
    }
  }

  return importers;
}

function assertSpecifiersMatch({ sourceLabel, manifestSpecifiers, lockSpecifiers, errors }) {
  if (!lockSpecifiers) {
    errors.push(`${sourceLabel}: missing lockfile importer/package entry`);
    return;
  }

  for (const [name, expected] of Object.entries(manifestSpecifiers)) {
    const actual = lockSpecifiers[name];
    if (actual === undefined) {
      errors.push(`${sourceLabel}: missing ${name} (${expected})`);
    } else if (actual !== expected) {
      errors.push(`${sourceLabel}: ${name} specifier mismatch (manifest ${expected}, lockfile ${actual})`);
    }
  }
}

function main() {
  const rootPackage = readJson(path.join(root, "package.json"));
  const packagePaths = workspacePackagePaths(rootPackage);
  const manifests = packagePaths
    .map(readManifest)
    .filter(({ manifestPath }) => existsSync(manifestPath));

  const packageLock = readJson(path.join(root, "package-lock.json"));
  const pnpmImporters = parsePnpmImporters(readFileSync(path.join(root, "pnpm-lock.yaml"), "utf8"));
  const errors = [];

  for (const { packagePath, manifest } of manifests) {
    const manifestSpecifiers = collectManifestSpecifiers(manifest);
    const packageLockSpecifiers = collectPackageLockSpecifiers(packageLock, packagePath);
    const pnpmLockSpecifiers = pnpmImporters[normalizePath(packagePath)];

    assertSpecifiersMatch({
      sourceLabel: `${packagePath} package-lock.json`,
      manifestSpecifiers,
      lockSpecifiers: packageLockSpecifiers,
      errors,
    });

    assertSpecifiersMatch({
      sourceLabel: `${packagePath} pnpm-lock.yaml`,
      manifestSpecifiers,
      lockSpecifiers: pnpmLockSpecifiers,
      errors,
    });
  }

  if (errors.length > 0) {
    console.error("[verify-lockfiles] Direct dependency specifier drift detected:");
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }

  console.log(`[verify-lockfiles] Direct dependency specifiers match across ${manifests.length} package manifests.`);
}

main();
