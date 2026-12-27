#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HARNESS_SCRIPT = path.join(ROOT, "scripts", "codegen-drift-check.mjs");
const UNIQUE_SUFFIX = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;

function runHarness(args = []) {
  const result = spawnSync(process.execPath, [HARNESS_SCRIPT, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: "pipe",
    timeout: 30_000,
  });

  return {
    status: result.status ?? 1,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`,
    error: result.error ?? null,
    signal: result.signal ?? null,
  };
}

function fail(message) {
  console.error(`[codegen-drift-harness] FAIL: ${message}`);
}

const cases = [];
// An edited contract makes every check-only run report drift, which is not what this harness asserts.
const contractIsDirty = spawnSync("git", ["diff", "--quiet", "HEAD", "--", "lib/api-spec/openapi.yaml"], {
  cwd: ROOT,
}).status === 1;

try {
  const missingBase = `__codegen-drift-harness-missing-base-${UNIQUE_SUFFIX}`;
  const missingHead = `__codegen-drift-harness-missing-head-${UNIQUE_SUFFIX}`;

  const strictMissing = runHarness([
    "--base",
    missingBase,
    "--head",
    missingHead,
    "--strict-missing-refs",
  ]);
  cases.push({
    name: "strict missing refs exits non-zero",
    passed: strictMissing.status === 1,
    output: strictMissing.output,
  });
  if (strictMissing.error) cases[cases.length - 1].error = strictMissing.error.message;
  if (strictMissing.signal) cases[cases.length - 1].signal = `terminated by ${strictMissing.signal}`;

  if (!contractIsDirty) {
    const nonStrictMissing = runHarness(["--base", missingBase, "--head", missingHead]);
    const nonStrictOutput = nonStrictMissing.output;
    cases.push({
      name: "non-strict missing refs exits zero",
      passed: nonStrictMissing.status === 0 && /fallback behavior enabled; running generation for safety/i.test(nonStrictOutput),
      output: nonStrictOutput,
    });
    if (nonStrictMissing.error) cases[cases.length - 1].error = nonStrictMissing.error.message;
    if (nonStrictMissing.signal) cases[cases.length - 1].signal = `terminated by ${nonStrictMissing.signal}`;

    const stableRefs = runHarness(["--base", "HEAD", "--head", "HEAD"]);
    const stableOutput = stableRefs.output;
    cases.push({
      name: "valid refs with check-only skip do not fail",
      passed: stableRefs.status === 0 && !/strict-missing-refs is enabled; failing check-only so CI is deterministic/i.test(stableOutput),
      output: stableOutput,
    });
    if (stableRefs.error) cases[cases.length - 1].error = stableRefs.error.message;
    if (stableRefs.signal) cases[cases.length - 1].signal = `terminated by ${stableRefs.signal}`;
  }

  if (contractIsDirty) {
    console.log("[codegen-drift-harness] openapi.yaml has uncommitted changes; exit-zero assertions skipped.");
  }

  const failures = cases.filter((item) => !item.passed);
  if (failures.length > 0) {
    for (const failure of failures) {
      fail(`${failure.name}`);
      if (failure.output?.trim()) {
        console.error(`  output: ${failure.output.trim().split("\n")[0]}`);
      }
      if (failure.error) {
        console.error(`  error: ${failure.error}`);
      }
      if (failure.signal) {
        console.error(`  signal: ${failure.signal}`);
      }
    }
    process.exit(1);
  }

  console.log("[codegen-drift-harness] all assertions passed");
  process.exit(0);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
