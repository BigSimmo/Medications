import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { hasRemoteSyncGuard } from "./remote-sync-guard.js";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

describe("remote database sync wrapper safety", () => {
  it("validates DATABASE_URL before running schema migration", () => {
    const script = readFileSync(resolve(ROOT, "scripts/sync-remote-db-from-local.ps1"), "utf8");
    expect(hasRemoteSyncGuard(script)).toBe(true);
    expect(hasRemoteSyncGuard(script.replace("function Assert-DatabaseUrlAllowed", "function Missing"))).toBe(false);
    expect(hasRemoteSyncGuard(script.replace(/^Assert-DatabaseUrlAllowed/m, "# Assert-DatabaseUrlAllowed"))).toBe(false);
    expect(hasRemoteSyncGuard("& $Node $Tsx $SchemaScript\n" + script)).toBe(false);
    expect(hasRemoteSyncGuard("if ($true) { & $Node $Tsx $SchemaScript }\n" + script)).toBe(false);
    const guardDefinition = script.indexOf("function Assert-DatabaseUrlAllowed");
    const guardCall = script.indexOf("Assert-DatabaseUrlAllowed", guardDefinition + "function Assert-DatabaseUrlAllowed".length);
    const migrationCall = script.indexOf("& $Node $Tsx $SchemaScript");

    expect(guardDefinition).toBeGreaterThanOrEqual(0);
    expect(guardCall).toBeGreaterThan(guardDefinition);
    expect(migrationCall).toBeGreaterThan(guardCall);
  });

  it("does not rely on a hosted-provider denylist for remote safety", () => {
    const script = readFileSync(resolve(ROOT, "scripts/sync-remote-db-from-local.ps1"), "utf8");
    const guardBody = script.slice(
      script.indexOf("function Assert-DatabaseUrlAllowed"),
      script.indexOf("$ProjectRoot = Get-ProjectRoot"),
    );

    expect(guardBody).toContain("Refusing to touch non-local database");
    expect(guardBody).not.toMatch(/railway|rlwy|neon|supabase|amazonaws/i);
  });
});
