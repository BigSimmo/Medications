#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];
const warnings = [];
const notes = [];

function relative(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}

function requireFile(filePath, label = relative(filePath)) {
  if (!existsSync(filePath)) {
    failures.push(`Missing required local file: ${label}`);
    return false;
  }
  return true;
}

function readJson(filePath, label = relative(filePath)) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    failures.push(`${label} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function git(args) {
  try {
    return execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

const packageJsonPath = path.join(root, "package.json");
const identityPath = path.join(root, ".project-identity.json");
const boundaryPath = path.join(root, ".project-boundary.json");

requireFile(packageJsonPath);
requireFile(path.join(root, "pnpm-lock.yaml"));
requireFile(path.join(root, "package-lock.json"));
requireFile(path.join(root, ".env.example"));
requireFile(identityPath);
requireFile(boundaryPath);
requireFile(path.join(root, "README.md"));
requireFile(path.join(root, "AGENTS.md"));
requireFile(path.join(root, "SETUP.md"));
requireFile(path.join(root, ".nvmrc"));

const packageJson = existsSync(packageJsonPath) ? readJson(packageJsonPath) : null;
const identity = existsSync(identityPath) ? readJson(identityPath) : null;

const nodeMajor = Number(process.versions.node.split(".")[0]);
if (!Number.isInteger(nodeMajor) || nodeMajor < 24) {
  failures.push(`Node.js 24 or newer is required; current runtime is ${process.version}.`);
} else {
  notes.push(`Node.js runtime OK: ${process.version}`);
}

if (packageJson?.packageManager !== "pnpm@11.1.1") {
  failures.push(`package.json packageManager must be pnpm@11.1.1; found ${packageJson?.packageManager ?? "(missing)"}.`);
}

if (packageJson?.engines?.node !== ">=24") {
  warnings.push(`package.json engines.node is ${packageJson?.engines?.node ?? "(missing)"}; expected >=24 for this workspace.`);
}

if (identity?.projectId !== "medications" || identity?.packageName !== "medications") {
  failures.push("Project identity mismatch: expected projectId/packageName to be medications.");
}

if (identity?.expectedPackageManager !== "pnpm") {
  warnings.push(`Project identity expectedPackageManager is ${identity?.expectedPackageManager ?? "(missing)"}; expected pnpm.`);
}

const envTracked = git(["ls-files", ".env", ".env.*"])
  .split(/\r?\n/)
  .filter(Boolean)
  .filter((entry) => entry !== ".env.example");
if (envTracked.length) {
  failures.push(`Sensitive env files are tracked by Git: ${envTracked.join(", ")}`);
}

const envExamplePath = path.join(root, ".env.example");
if (existsSync(envExamplePath)) {
  const envExample = readFileSync(envExamplePath, "utf8");
  for (const key of ["DATABASE_URL", "PORT", "ADMIN_API_KEY", "POSTGRES_PASSWORD", "ALLOWED_ORIGINS"]) {
    if (!new RegExp(`^${key}=`, "m").test(envExample)) {
      warnings.push(`.env.example does not document ${key}.`);
    }
  }
}

if (!existsSync(path.join(root, "node_modules"))) {
  warnings.push("node_modules is missing. Run npm ci for CI parity, then pnpm install for local workspace development.");
} else {
  notes.push("Dependency directory present: node_modules");
}

if (existsSync(path.join(root, "pnpm-lock.yaml")) && existsSync(path.join(root, "package-lock.json"))) {
  notes.push("Both pnpm-lock.yaml and package-lock.json are present intentionally: pnpm for local workspace development, npm ci for CI compatibility.");
}

if (!process.env.DATABASE_URL || !process.env.ADMIN_API_KEY) {
  notes.push("Fixture development does not require DATABASE_URL or ADMIN_API_KEY. Live API/Docker/self-hosted runs do require local secret values.");
}

console.log("[check-env] Medications local environment check");
for (const note of notes) console.log(`[check-env] note: ${note}`);
for (const warning of warnings) console.warn(`[check-env] warning: ${warning}`);

if (failures.length) {
  console.error("[check-env] failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("[check-env] passed.");
