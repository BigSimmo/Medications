#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const {
  VERIFY_CI_STAMP_MAX_AGE_MS,
  VERIFY_CI_STAMP_RELATIVE_PATH,
  VERIFY_CI_STAMP_SCHEMA_VERSION,
  VERIFY_CI_STEP_VERSION,
  VERIFY_CI_STEPS,
} = require("./verify-ci-config.cjs");

const protectedBranch = "main";
const zeroOid = /^0+$/;
const repoRoot = path.resolve(__dirname, "..");
const FOLLOWUP_BRANCH_PATTERN = /^codex\/(?:backup|local-backup|spark|temporary)(?:[/-]|$)/;

function parsePrePushInput(input) {
  return String(input || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [localRef = "", localOid = "", remoteRef = "", remoteOid = ""] = line.split(/\s+/);
      return { localRef, localOid, remoteRef, remoteOid };
    });
}

function isFollowupBranch(branch) {
  return typeof branch === "string" && FOLLOWUP_BRANCH_PATTERN.test(branch);
}

function branchFromRef(ref) {
  if (!ref || ref === "(delete)") return null;
  if (ref === protectedBranch) return protectedBranch;
  const prefix = "refs/heads/";
  return ref.startsWith(prefix) ? ref.slice(prefix.length) : null;
}

function isDeleteUpdate(update) {
  return update.localRef === "(delete)" || zeroOid.test(update.localOid);
}

function describeUpdate(update) {
  return (update.localRef || "(unknown)") + " -> " + (update.remoteRef || "(unknown)");
}

function unique(values) {
  return [...new Set(values)];
}

function decidePush(updates) {
  const mainUpdates = updates.filter(
    (update) => branchFromRef(update.localRef) === protectedBranch || branchFromRef(update.remoteRef) === protectedBranch,
  );
  if (mainUpdates.length) {
    return {
      action: "block-main",
      blockedUpdates: mainUpdates.map(describeUpdate),
      featureBranches: [],
    };
  }

  const featureBranches = unique(
    updates
      .filter((update) => !isDeleteUpdate(update))
      .map((update) => branchFromRef(update.remoteRef) || branchFromRef(update.localRef))
      .filter((branch) => branch && branch !== protectedBranch),
  );

  return {
    action: featureBranches.length ? "verify-feature-branch" : "allow",
    blockedUpdates: [],
    featureBranches,
  };
}

function sameSteps(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function assessVerifyStamp({
  dirtyTracked,
  env = process.env,
  head,
  maxAgeMs = VERIFY_CI_STAMP_MAX_AGE_MS,
  nowMs = Date.now(),
  stamp,
  tree,
}) {
  if (env.MEDICATIONS_FORCE_PRE_PUSH_VERIFY === "1")
    return { shouldRun: true, reason: "forced by MEDICATIONS_FORCE_PRE_PUSH_VERIFY=1" };
  if (dirtyTracked) return { shouldRun: true, reason: "tracked files are dirty" };
  if (!stamp) return { shouldRun: true, reason: "no verify:ci success stamp found" };
  if (stamp.schemaVersion !== VERIFY_CI_STAMP_SCHEMA_VERSION) return { shouldRun: true, reason: "verify:ci stamp schema changed" };
  if (stamp.stepVersion !== VERIFY_CI_STEP_VERSION) return { shouldRun: true, reason: "verify:ci step version changed" };
  if (!sameSteps(stamp.steps, VERIFY_CI_STEPS)) return { shouldRun: true, reason: "verify:ci step list changed" };
  if (stamp.head !== head) return { shouldRun: true, reason: "verify:ci stamp does not match HEAD" };
  if (stamp.tree !== tree) return { shouldRun: true, reason: "verify:ci stamp does not match HEAD tree" };
  const verifiedMs = Date.parse(stamp.verifiedAt || "");
  if (!Number.isFinite(verifiedMs)) return { shouldRun: true, reason: "verify:ci stamp timestamp is invalid" };
  if (nowMs - verifiedMs > maxAgeMs) return { shouldRun: true, reason: "verify:ci stamp is older than 24 hours" };
  if (verifiedMs - nowMs > 5 * 60 * 1000) return { shouldRun: true, reason: "verify:ci stamp timestamp is in the future" };
  return { shouldRun: false, reason: "current HEAD has a fresh verify:ci success stamp" };
}

function runGit(args) {
  return execFileSync("git", args, { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true }).trim();
}

function currentGitState() {
  try {
    return {
      dirtyTracked: runGit(["status", "--porcelain", "--untracked-files=no"]) !== "",
      head: runGit(["rev-parse", "HEAD"]),
      tree: runGit(["rev-parse", "HEAD^{tree}"]),
    };
  } catch {
    return { dirtyTracked: true, head: "", tree: "" };
  }
}

function currentBranchName() {
  try {
    const branch = runGit(["symbolic-ref", "--short", "HEAD"]);
    return branch ? branch.trim() : null;
  } catch {
    return null;
  }
}

function runBranchFastGuard() {
  const command = process.platform === "win32" ? "cmd.exe" : "npm";
  const args = process.platform === "win32" ? ["/d", "/s", "/c", "npm.cmd", "run", "check:branch:fast"] : ["run", "check:branch:fast"];
  const logPath = path.join(repoRoot, ".local", "pre-push-verify.log");
  fs.mkdirSync(path.dirname(logPath), { recursive: true });

  const result = spawnSync(command, args, {
    cwd: repoRoot,
    env: { ...process.env, MEDICATIONS_PRE_PUSH_GUARD: "1" },
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  fs.writeFileSync(logPath, output);
  if (result.error) {
    console.error("[pre-push] FAIL: could not start npm run check:branch:fast: " + result.error.message);
    console.error("[pre-push] Full pre-push log: " + logPath);
    return 1;
  }
  if ((result.status ?? 1) !== 0) {
    const tail = output.trim().split(/\r?\n/).slice(-80).join("\n");
    if (tail) console.error(tail);
    console.error("[pre-push] Full pre-push log: " + logPath);
  }
  return result.status ?? 1;
}

function readVerifyStamp() {
  const stampPath = path.join(repoRoot, VERIFY_CI_STAMP_RELATIVE_PATH);
  if (!fs.existsSync(stampPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(stampPath, "utf8"));
  } catch {
    return null;
  }
}

function runVerifyCi() {
  const command = process.platform === "win32" ? "cmd.exe" : "npm";
  const args = process.platform === "win32" ? ["/d", "/s", "/c", "npm.cmd", "run", "verify:ci"] : ["run", "verify:ci"];
  const logPath = path.join(repoRoot, ".local", "pre-push-verify.log");
  fs.mkdirSync(path.dirname(logPath), { recursive: true });

  const result = spawnSync(command, args, {
    cwd: repoRoot,
    env: { ...process.env, MEDICATIONS_PRE_PUSH_GUARD: "1" },
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  fs.writeFileSync(logPath, output);
  if (result.error) {
    console.error("[pre-push] FAIL: could not start npm run verify:ci: " + result.error.message);
    console.error("[pre-push] Full verify log: " + logPath);
    return 1;
  }
  if ((result.status ?? 1) !== 0) {
    const tail = output.trim().split(/\r?\n/).slice(-80).join("\n");
    if (tail) console.error(tail);
    console.error("[pre-push] Full verify log: " + logPath);
  }
  return result.status ?? 1;
}

function pushedState(updates) {
  const state = currentGitState();
  if (!state.head || updates.some(update =>
    !isDeleteUpdate(update) && branchFromRef(update.remoteRef) && update.localOid !== state.head
  )) {
    throw new Error("Check out the commit being pushed and verify each distinct branch tip separately.");
  }
  return state;
}

function main() {
  const updates = parsePrePushInput(fs.readFileSync(0, "utf8"));
  const decision = decidePush(updates);

  if (decision.action === "block-main") {
    console.error("[pre-push] FAIL: direct pushes to main are blocked for BigSimmo/Medications.");
    for (const update of decision.blockedUpdates) console.error("  - " + update);
    console.error("[pre-push] Push a feature branch and open a pull request instead.");
    process.exit(1);
  }

  if (decision.action === "allow") {
    console.log("[pre-push] No feature-branch updates detected; skipping npm run verify:ci.");
    return;
  }

  console.log("[pre-push] Feature branch push detected: " + decision.featureBranches.join(", "));
  const currentBranch = currentBranchName();
  if (currentBranch && isFollowupBranch(currentBranch)) {
    console.log("[pre-push] Follow-up branch detected: " + currentBranch + ". Running check:branch:fast before verify:ci.");
    const branchFastStatus = runBranchFastGuard();
    if (branchFastStatus !== 0) {
      console.error("[pre-push] FAIL: npm run check:branch:fast failed. Push was blocked.");
      process.exit(branchFastStatus || 1);
    }
    console.log("[pre-push] npm run check:branch:fast passed.");
  }
  const stampDecision = assessVerifyStamp({ ...pushedState(updates), stamp: readVerifyStamp() });
  if (!stampDecision.shouldRun) {
    console.log("[pre-push] " + stampDecision.reason + "; skipping npm run verify:ci.");
    return;
  }
  console.log("[pre-push] Running npm run verify:ci before push: " + stampDecision.reason + ".");
  const status = runVerifyCi();
  if (status !== 0) {
    console.error("[pre-push] FAIL: npm run verify:ci failed. Push was blocked.");
    process.exit(status || 1);
  }
  const verified = assessVerifyStamp({ ...pushedState(updates), stamp: readVerifyStamp(), env: {} });
  if (verified.shouldRun) throw new Error("Verification incomplete: " + verified.reason);
  console.log("[pre-push] npm run verify:ci passed; continuing push.");
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error("[pre-push] FAIL: " + (error?.message || error));
    process.exit(1);
  }
}

module.exports = {
  VERIFY_CI_STAMP_MAX_AGE_MS,
  VERIFY_CI_STEP_VERSION,
  VERIFY_CI_STEPS,
  assessVerifyStamp,
  branchFromRef,
  decidePush,
  isDeleteUpdate,
  isFollowupBranch,
  parsePrePushInput,
};
