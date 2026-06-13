#!/usr/bin/env node
"use strict";

const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const workflowDir = path.join(repoRoot, ".github", "workflows");
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
const repository = process.env.GITHUB_REPOSITORY || inferRepositoryFromGit();

function inferRepositoryFromGit() {
  try {
    const remote = execFileSync("git", ["remote", "get-url", "origin"], {
      cwd: repoRoot,
      encoding: "utf8",
      windowsHide: true,
    }).trim();
    const match = remote.match(/github\.com[:/](?<owner>[^/]+)\/(?<repo>[^/.]+)(?:\.git)?$/i);
    if (match?.groups) return `${match.groups.owner}/${match.groups.repo}`;
  } catch {
    return "";
  }
  return "";
}

function parseWorkflowJobNames() {
  const names = new Set();
  for (const entry of fs.readdirSync(workflowDir, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.ya?ml$/i.test(entry.name)) continue;
    const workflowPath = path.join(workflowDir, entry.name);
    const workflowText = fs.readFileSync(workflowPath, "utf8");
    if (!workflowRunsForPullRequests(workflowText)) continue;
    const source = workflowText.split(/\r?\n/);
    let inJobs = false;
    let currentJob = null;

    for (const line of source) {
      if (/^jobs:\s*(?:#.*)?$/.test(line)) {
        inJobs = true;
        currentJob = null;
        continue;
      }

      if (inJobs && /^\S/.test(line) && !/^jobs:\s*/.test(line)) {
        inJobs = false;
        currentJob = null;
      }

      if (!inJobs) continue;

      const jobMatch = line.match(/^  ([A-Za-z0-9_-]+):\s*(?:#.*)?$/);
      if (jobMatch) {
        currentJob = { id: jobMatch[1], hasExplicitName: false };
        names.add(currentJob.id);
        continue;
      }

      const nameMatch = line.match(/^    name:\s*(.+?)\s*$/);
      if (currentJob && nameMatch && !currentJob.hasExplicitName) {
        currentJob.hasExplicitName = true;
        names.delete(currentJob.id);
        names.add(unquoteYamlScalar(nameMatch[1]));
      }
    }
  }
  return names;
}

function workflowRunsForPullRequests(workflowText) {
  const source = workflowText.split(/\r?\n/);
  for (let index = 0; index < source.length; index += 1) {
    const line = source[index];
    if (/^on:\s*pull_request(?:_target)?\s*(?:#.*)?$/.test(line)) return true;
    if (/^on:\s*\[.*pull_request(?:_target)?.*\]\s*(?:#.*)?$/.test(line)) return true;
    if (!/^on:\s*(?:#.*)?$/.test(line)) continue;

    for (let nestedIndex = index + 1; nestedIndex < source.length; nestedIndex += 1) {
      const nested = source[nestedIndex];
      if (/^\S/.test(nested)) break;
      if (/^  pull_request(?:_target)?:\s*(?:#.*)?$/.test(nested)) return true;
    }
  }
  return false;
}

function unquoteYamlScalar(value) {
  const trimmed = value.replace(/\s+#.*$/, "").trim();
  const quoted = trimmed.match(/^(['"])(.*)\1$/);
  return quoted ? quoted[2] : trimmed;
}

function api(pathname, options = {}) {
  if (!repository) throw new Error("Cannot infer GitHub repository from GITHUB_REPOSITORY or origin remote.");
  const apiPath = pathname.replace("{repo}", repository);

  if (!token) {
    const result = spawnSync("gh", ["api", "-H", "Accept: application/vnd.github+json", apiPath], {
      cwd: repoRoot,
      encoding: "utf8",
      windowsHide: true,
    });
    if (result.status !== 0) {
      if (options.allow404 && (result.stderr.includes("404") || result.stdout.includes("404"))) return null;
      if (options.allow403 && (result.stderr.includes("403") || result.stdout.includes("403"))) return null;
      throw new Error(result.stderr.trim() || result.stdout.trim() || `gh api exited with ${result.status}`);
    }
    return JSON.parse(result.stdout);
  }

  const url = `https://api.github.com/${apiPath.replace(/^\/+/, "")}`;
  const result = spawnSync(
    process.execPath,
    [
      "-e",
      `
const url = process.argv[1];
fetch(url, {
  headers: {
    Accept: "application/vnd.github+json",
    Authorization: "Bearer " + process.env.BRANCH_SAFETY_TOKEN,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "medications-branch-safety-guard"
  }
}).then(async (response) => {
  const body = await response.text();
  if (!response.ok) {
    console.error(body);
    process.exit(response.status);
  }
  process.stdout.write(body);
}).catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
`,
      url,
    ],
    {
      cwd: repoRoot,
      encoding: "utf8",
      env: { ...process.env, BRANCH_SAFETY_TOKEN: token },
      windowsHide: true,
    },
  );
  if (result.status !== 0) {
    if (options.allow404 && result.status === 404) return null;
    if (
      options.allow403 &&
      (result.status === 403 ||
        result.stderr.includes('"status":"403"') ||
        result.stdout.includes('"status":"403"') ||
        result.stderr.includes("Resource not accessible by integration") ||
        result.stdout.includes("Resource not accessible by integration"))
    ) {
      return null;
    }
    throw new Error(result.stderr.trim() || result.stdout.trim() || `GitHub API exited with ${result.status}`);
  }
  return JSON.parse(result.stdout);
}

function isAllBranches(include) {
  return include.includes("refs/heads/*") || include.includes("~ALL");
}

function conditionIncludesDefaultBranch(conditions, defaultBranch) {
  const include = conditions?.ref_name?.include || [];
  return include.includes(`refs/heads/${defaultBranch}`) || include.includes("~DEFAULT_BRANCH");
}

function collectRequiredStatusChecksFromRuleset(ruleset) {
  return ruleset.rules
    .filter((rule) => rule.type === "required_status_checks")
    .flatMap((rule) => rule.parameters?.required_status_checks || [])
    .map((check) => check.context)
    .filter(Boolean);
}

function collectBranchProtectionContexts(protection) {
  const statusChecks = protection?.required_status_checks;
  if (!statusChecks) return [];
  const checkContexts = (statusChecks.checks || []).map((check) => check.context).filter(Boolean);
  return checkContexts.length > 0 ? checkContexts : statusChecks.contexts || [];
}

function assertNoManualReviews(scope, parameters) {
  const approvals = Number(parameters?.required_approving_review_count || 0);
  const reviewers = parameters?.required_reviewers || [];
  if (approvals !== 0 || reviewers.length > 0 || parameters?.require_code_owner_review) {
    throw new Error(`${scope} reintroduces manual review requirements.`);
  }
}

function main() {
  const knownChecks = parseWorkflowJobNames();
  if (knownChecks.size === 0) throw new Error("No pull-request workflow job names were found.");

  const repo = api("repos/{repo}");
  const defaultBranch = repo.default_branch;
  const rulesets = api("repos/{repo}/rulesets");
  const detailedRulesets = rulesets.map((ruleset) => api(`repos/{repo}/rulesets/${ruleset.id}`));
  let branchProtection = null;

  branchProtection = api(`repos/{repo}/branches/${defaultBranch}/protection`, { allow403: true, allow404: true });

  const staleContexts = new Set();
  const allBranchGateRules = [];

  for (const ruleset of detailedRulesets) {
    const include = ruleset.conditions?.ref_name?.include || [];
    const appliesToAllBranches = isAllBranches(include);

    for (const context of collectRequiredStatusChecksFromRuleset(ruleset)) {
      if (!knownChecks.has(context)) staleContexts.add(`${ruleset.name}: ${context}`);
    }

    for (const rule of ruleset.rules) {
      if (rule.type === "pull_request") assertNoManualReviews(`ruleset "${ruleset.name}"`, rule.parameters);
      if (appliesToAllBranches && (rule.type === "pull_request" || rule.type === "required_status_checks")) {
        allBranchGateRules.push(`${ruleset.name}: ${rule.type}`);
      }
    }

    const protectsDefault = conditionIncludesDefaultBranch(ruleset.conditions, defaultBranch);
    if (protectsDefault) {
      const hasStatusChecks = ruleset.rules.some((rule) => rule.type === "required_status_checks");
      const hasPullRequestGate = ruleset.rules.some((rule) => rule.type === "pull_request");
      if (!hasStatusChecks || !hasPullRequestGate) {
        throw new Error(`default-branch ruleset "${ruleset.name}" is missing PR or status-check protection.`);
      }
    }
  }

  if (branchProtection?.required_pull_request_reviews) {
    assertNoManualReviews("classic branch protection", {
      required_approving_review_count: branchProtection.required_pull_request_reviews.required_approving_review_count,
      require_code_owner_review: branchProtection.required_pull_request_reviews.require_code_owner_reviews,
      required_reviewers: [],
    });
  }
  if (!branchProtection) {
    console.log("[branch-safety] classic branch protection is absent or not readable by this token.");
  }

  for (const context of collectBranchProtectionContexts(branchProtection)) {
    if (!knownChecks.has(context)) staleContexts.add(`classic branch protection: ${context}`);
  }

  if (staleContexts.size > 0) {
    throw new Error(`Required checks reference unknown or non-PR workflow job names:\n${[...staleContexts].join("\n")}`);
  }

  if (allBranchGateRules.length > 0) {
    throw new Error(`Required PR/status-check rules apply to every branch:\n${allBranchGateRules.join("\n")}`);
  }

  console.log(`[branch-safety] repository: ${repository}`);
  console.log(`[branch-safety] default branch: ${defaultBranch}`);
  console.log(`[branch-safety] PR workflow check contexts: ${[...knownChecks].sort().join(", ")}`);
  console.log("[branch-safety] rulesets and branch protection are consistent.");
}

try {
  main();
} catch (error) {
  console.error(`[branch-safety] FAIL: ${error.message}`);
  process.exit(1);
}
