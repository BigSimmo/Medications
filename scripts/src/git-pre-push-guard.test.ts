import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

interface PushUpdate {
  localRef: string;
  localOid: string;
  remoteRef: string;
  remoteOid: string;
}

interface PushDecision {
  action: "allow" | "block-main" | "verify-feature-branch";
  blockedUpdates: string[];
  featureBranches: string[];
}

interface VerifyStamp {
  schemaVersion: number;
  stepVersion: string;
  steps: string[];
  head: string;
  tree: string;
  verifiedAt: string;
}

interface GitPrePushGuard {
  VERIFY_CI_STAMP_MAX_AGE_MS: number;
  VERIFY_CI_STEP_VERSION: string;
  VERIFY_CI_STEPS: string[];
  assessVerifyStamp(input: {
    dirtyTracked: boolean;
    env?: Record<string, string | undefined>;
    head: string;
    maxAgeMs?: number;
    nowMs?: number;
    stamp: VerifyStamp | null;
    tree: string;
  }): { shouldRun: boolean; reason: string };
  branchFromRef(ref: string): string | null;
  decidePush(updates: PushUpdate[]): PushDecision;
  isDeleteUpdate(update: PushUpdate): boolean;
  isFollowupBranch(branch: string): boolean;
  parsePrePushInput(input: string): PushUpdate[];
}

const requireGuard = createRequire(import.meta.url);
const guard = requireGuard("../git-pre-push-guard.cjs") as GitPrePushGuard;
const nowMs = Date.parse("2026-05-28T12:00:00.000Z");

function validStamp(overrides: Partial<VerifyStamp> = {}): VerifyStamp {
  return {
    schemaVersion: 1,
    stepVersion: guard.VERIFY_CI_STEP_VERSION,
    steps: guard.VERIFY_CI_STEPS,
    head: "head-a",
    tree: "tree-a",
    verifiedAt: new Date(nowMs - 60_000).toISOString(),
    ...overrides,
  };
}

describe("git pre-push guard", () => {
  it("blocks pushes involving main", () => {
    const decision = guard.decidePush([
      {
        localRef: "refs/heads/codex/change",
        localOid: "abc123",
        remoteRef: "refs/heads/main",
        remoteOid: "def456",
      },
    ]);

    expect(decision.action).toBe("block-main");
    expect(decision.blockedUpdates).toEqual([
      "refs/heads/codex/change -> refs/heads/main",
    ]);
  });

  it("requires verification for feature branch updates", () => {
    expect(
      guard.decidePush([
        {
          localRef: "refs/heads/codex/verified-ci-stamp",
          localOid: "abc123",
          remoteRef: "refs/heads/codex/verified-ci-stamp",
          remoteOid: "def456",
        },
      ]),
    ).toEqual({
      action: "verify-feature-branch",
      blockedUpdates: [],
      featureBranches: ["codex/verified-ci-stamp"],
    });
  });

  it("skips verification when the current clean HEAD has a fresh matching stamp", () => {
    expect(
      guard.assessVerifyStamp({
        dirtyTracked: false,
        env: {},
        head: "head-a",
        nowMs,
        stamp: validStamp(),
        tree: "tree-a",
      }),
    ).toEqual({
      shouldRun: false,
      reason: "current HEAD has a fresh verify:ci success stamp",
    });
  });

  it("reruns verification when the stamp is stale, dirty, or forced", () => {
    expect(
      guard.assessVerifyStamp({
        dirtyTracked: false,
        env: {},
        head: "head-a",
        nowMs,
        stamp: validStamp({
          verifiedAt: new Date(
            nowMs - guard.VERIFY_CI_STAMP_MAX_AGE_MS - 1,
          ).toISOString(),
        }),
        tree: "tree-a",
      }).reason,
    ).toBe("verify:ci stamp is older than 24 hours");

    expect(
      guard.assessVerifyStamp({
        dirtyTracked: true,
        env: {},
        head: "head-a",
        nowMs,
        stamp: validStamp(),
        tree: "tree-a",
      }).reason,
    ).toBe("tracked files are dirty");

    expect(
      guard.assessVerifyStamp({
        dirtyTracked: false,
        env: { MEDICATIONS_FORCE_PRE_PUSH_VERIFY: "1" },
        head: "head-a",
        nowMs,
        stamp: validStamp(),
        tree: "tree-a",
      }).reason,
    ).toBe("forced by MEDICATIONS_FORCE_PRE_PUSH_VERIFY=1");
  });

  it("allows branch deletes and tag pushes without verification", () => {
    const deleteUpdate = {
      localRef: "(delete)",
      localOid: "0000000000000000000000000000000000000000",
      remoteRef: "refs/heads/codex/old-branch",
      remoteOid: "def456",
    };

    expect(guard.isDeleteUpdate(deleteUpdate)).toBe(true);
    expect(
      guard.decidePush([
        deleteUpdate,
        {
          localRef: "refs/tags/v1",
          localOid: "abc123",
          remoteRef: "refs/tags/v1",
          remoteOid: "0000000000000000000000000000000000000000",
        },
      ]).action,
    ).toBe("allow");
  });

  it("parses Git pre-push stdin updates", () => {
    const updates = guard.parsePrePushInput(
      "refs/heads/codex/a abc123 refs/heads/codex/a 0000000000000000000000000000000000000000\n",
    );

    expect(updates).toEqual([
      {
        localRef: "refs/heads/codex/a",
        localOid: "abc123",
        remoteRef: "refs/heads/codex/a",
        remoteOid: "0000000000000000000000000000000000000000",
      },
    ]);
    expect(guard.branchFromRef("refs/heads/codex/a")).toBe("codex/a");
  });

  it("recognizes slash- and hyphen-scoped follow-up branches", () => {
    expect(guard.isFollowupBranch("codex/backup")).toBe(true);
    expect(guard.isFollowupBranch("codex/backup/fix")).toBe(true);
    expect(guard.isFollowupBranch("codex/backup-20260624-191825")).toBe(true);
    expect(guard.isFollowupBranch("codex/local-backup-20260624")).toBe(true);
    expect(guard.isFollowupBranch("codex/spark-ui")).toBe(true);
    expect(guard.isFollowupBranch("codex/temporary")).toBe(true);
    expect(guard.isFollowupBranch("codex/backups")).toBe(false);
    expect(guard.isFollowupBranch("feature/backup-20260624")).toBe(false);
  });
});
