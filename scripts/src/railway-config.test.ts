import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function parseRailwayToml(raw: string): Record<string, Record<string, string | number | string[]>> {
  const result: Record<string, Record<string, string | number | string[]>> = {};
  let section = "";
  const lines = raw.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].replace(/#.*$/, "").trim();
    if (!line) continue;

    const sectionMatch = /^\[([A-Za-z0-9_.-]+)\]$/.exec(line);
    if (sectionMatch) {
      section = sectionMatch[1];
      result[section] ??= {};
      continue;
    }

    const eqIndex = line.indexOf("=");
    if (eqIndex === -1 || !section) {
      throw new Error(`Unexpected railway.toml line ${i + 1}: ${lines[i]}`);
    }

    const key = line.slice(0, eqIndex).trim();
    let valueText = line.slice(eqIndex + 1).trim();

    if (valueText.startsWith("[")) {
      while (!valueText.includes("]") && i + 1 < lines.length) {
        i += 1;
        valueText += ` ${lines[i].replace(/#.*$/, "").trim()}`;
      }
      const normalized = valueText.replace(/,\s*\]/g, "]");
      const parsed = JSON.parse(normalized);
      if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === "string")) {
        throw new Error(`Expected string array for ${section}.${key}`);
      }
      result[section][key] = parsed;
    } else if (valueText.startsWith('"') && valueText.endsWith('"')) {
      result[section][key] = JSON.parse(valueText);
    } else if (/^\d+$/.test(valueText)) {
      result[section][key] = Number(valueText);
    } else {
      throw new Error(`Unsupported railway.toml value for ${section}.${key}: ${valueText}`);
    }
  }

  return result;
}

function globToRegExp(pattern: string): RegExp {
  const cleaned = pattern.replace(/^\/+/, "");
  let regex = "^";
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === "*" && cleaned[i + 1] === "*") {
      if (cleaned[i + 2] === "/") {
        regex += "(?:.*/)?";
        i += 2;
      } else {
        regex += ".*";
        i += 1;
      }
    } else if (ch === "*") {
      regex += "[^/]*";
    } else if (/[.+?^${}()|[\]\\]/.test(ch)) {
      regex += `\\${ch}`;
    } else {
      regex += ch;
    }
  }
  regex += "$";
  return new RegExp(regex);
}

function matchesWatchPatterns(patterns: string[], repoRelativePath: string): boolean {
  const normalized = repoRelativePath.replace(/^\/+/, "").replace(/\\/g, "/");
  let matched = false;
  for (const rawPattern of patterns) {
    const isNegated = rawPattern.startsWith("!");
    const pattern = isNegated ? rawPattern.slice(1) : rawPattern;
    if (globToRegExp(pattern).test(normalized)) {
      matched = !isNegated;
    }
  }
  return matched;
}

function extractDockerfileBuildCopySources(dockerfileRaw: string): string[] {
  const sources: string[] = [];
  for (const rawLine of dockerfileRaw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (/^FROM\s+.*\s+AS\s+runtime\b/i.test(line)) break;
    if (!/^COPY\s+/i.test(line)) continue;
    if (/^COPY\s+--from=/i.test(line)) continue;

    const tokens = line.replace(/^COPY\s+/i, "").split(/\s+/).filter((token) => !token.startsWith("--"));
    if (tokens.length < 2) continue;
    const srcTokens = tokens.slice(0, -1);
    for (const src of srcTokens) {
      if (src === "." || src === "./") continue;
      const normalized = src.replace(/^\.\//, "").replace(/\/+$/, "");
      if (normalized) sources.push(normalized);
    }
  }
  return sources;
}

describe("railway.toml deployment configuration", () => {
  const railwayToml = parseRailwayToml(
    fs.readFileSync(path.join(repoRoot, "railway.toml"), "utf8"),
  );
  const dockerfile = fs.readFileSync(path.join(repoRoot, "Dockerfile"), "utf8");

  it("installs linked packages against the final build context", () => {
    const build = dockerfile.split(/^FROM .* AS runtime/m)[0]!;
    const install = build.indexOf("RUN pnpm install --frozen-lockfile");
    expect(install).toBeGreaterThan(0);
    expect(build.slice(0, install)).toMatch(/^COPY \. \.$/m);
    expect(build.slice(install)).not.toMatch(/^(COPY|ADD)\s/im);
    expect(build.indexOf("RUN pnpm exec tsc --build --force")).toBeGreaterThan(install);
  });

  it("configures Dockerfile build and /api/readyz healthcheck", () => {
    expect(railwayToml.build?.builder).toBe("DOCKERFILE");
    expect(railwayToml.build?.dockerfilePath).toBe("Dockerfile");
    expect(railwayToml.deploy?.healthcheckPath).toBe("/api/readyz");
    expect(railwayToml.deploy?.restartPolicyType).toBe("ON_FAILURE");
  });

  it("declares explicit build.watchPatterns covering all runtime and Dockerfile inputs", () => {
    const watchPatterns = railwayToml.build?.watchPatterns;
    expect(Array.isArray(watchPatterns)).toBe(true);
    const patterns = watchPatterns as string[];
    expect(patterns.length).toBeGreaterThan(0);

    const requiredRuntimeInputs = [
      "Dockerfile",
      ".dockerignore",
      "railway.toml",
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      ".npmrc",
      ".project-identity.json",
      "tsconfig.json",
      "tsconfig.base.json",
      "artifacts/api-server/src/index.ts",
      "artifacts/api-server/static/drug-guide-provenance.js",
      "lib/api-spec/package.json",
      "lib/api-client-react/package.json",
      "lib/api-zod/package.json",
      "lib/db/src/index.ts",
      "scripts/ensure-pnpm.mjs",
      "scripts/package.json",
      "scripts/src/drugs-snapshot.json",
    ];

    for (const filePath of requiredRuntimeInputs) {
      expect(
        matchesWatchPatterns(patterns, filePath),
        `Expected railway.toml build.watchPatterns to match "${filePath}"`,
      ).toBe(true);
    }

    for (const copySrc of extractDockerfileBuildCopySources(dockerfile)) {
      const fullPath = path.join(repoRoot, copySrc);
      const probePath =
        fs.existsSync(fullPath) && fs.statSync(fullPath).isDirectory()
          ? `${copySrc}/package.json`
          : copySrc;
      expect(
        matchesWatchPatterns(patterns, probePath),
        `Expected railway.toml build.watchPatterns to cover Dockerfile COPY input "${copySrc}"`,
      ).toBe(true);
    }
  });

  it("does not trigger redeploys for docs-only or CI-only changes", () => {
    const watchPatterns = railwayToml.build?.watchPatterns;
    expect(Array.isArray(watchPatterns)).toBe(true);
    const patterns = watchPatterns as string[];

    for (const ignoredPath of [
      "README.md",
      "AGENTS.md",
      "docs/railway-deployment.md",
      ".github/workflows/ci.yml",
    ]) {
      expect(
        matchesWatchPatterns(patterns, ignoredPath),
        `Did not expect railway.toml build.watchPatterns to match "${ignoredPath}"`,
      ).toBe(false);
    }
  });
});
