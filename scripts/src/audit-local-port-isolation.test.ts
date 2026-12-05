import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";

interface PortIsolationAudit {
  isSameProjectVerificationSibling(
    candidate: string,
    entryName: string,
  ): boolean;
}

const requireAudit = createRequire(import.meta.url);
const audit = requireAudit(
  "../audit-local-port-isolation.cjs",
) as PortIsolationAudit;
const projectDirectoryName = path.basename(
  path.resolve(import.meta.dirname, "../.."),
);
const tempDirs: string[] = [];

function makeCandidate({
  entryName = `${projectDirectoryName}-main-check`,
  packageName = "medications",
  projectId = "medications",
}: {
  entryName?: string;
  packageName?: string;
  projectId?: string;
} = {}) {
  const parent = mkdtempSync(path.join(tmpdir(), "medications-port-audit-"));
  const candidate = path.join(parent, entryName);
  tempDirs.push(parent);
  writeFileSync(path.join(parent, "placeholder"), "");
  rmSync(path.join(parent, "placeholder"), { force: true });
  mkdirSync(candidate, { recursive: true });
  writeFileSync(
    path.join(candidate, "package.json"),
    `${JSON.stringify({ name: packageName }, null, 2)}\n`,
  );
  writeFileSync(
    path.join(candidate, ".project-identity.json"),
    `${JSON.stringify({ projectId, packageName }, null, 2)}\n`,
  );
  return { candidate, entryName };
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("local port isolation audit", () => {
  it("recognizes the same-project main-check verification sibling", () => {
    const { candidate, entryName } = makeCandidate();

    expect(audit.isSameProjectVerificationSibling(candidate, entryName)).toBe(
      true,
    );
  });

  it("does not classify arbitrary siblings or mismatched identities as verification siblings", () => {
    const arbitrary = makeCandidate({
      entryName: `${projectDirectoryName}-copy`,
    });
    const wrongProject = makeCandidate({ projectId: "other-medications" });
    const wrongPackage = makeCandidate({ packageName: "other-medications" });

    expect(
      audit.isSameProjectVerificationSibling(
        arbitrary.candidate,
        arbitrary.entryName,
      ),
    ).toBe(false);
    expect(
      audit.isSameProjectVerificationSibling(
        wrongProject.candidate,
        wrongProject.entryName,
      ),
    ).toBe(false);
    expect(
      audit.isSameProjectVerificationSibling(
        wrongPackage.candidate,
        wrongPackage.entryName,
      ),
    ).toBe(false);
  });
});
