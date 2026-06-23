/**
 * Central application configuration.
 *
 * Project identifiers are sourced from `.project-identity.json` at runtime so
 * renaming the project requires only one file change.  Environment flags are
 * computed once here and imported by any module that needs them.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadProjectIdentity(): {
  projectId: string;
  packageName: string;
  displayName: string;
} {
  // Resolve upward from src/lib (source) or dist/ (production bundle).
  const candidates = [
    path.join(__dirname, "..", ".project-identity.json"),       // dist/../.project-identity.json
    path.join(__dirname, "..", "..", ".project-identity.json"), // src/lib/../../.project-identity.json (source)
    path.join(__dirname, "..", "..", "..", "..", "..", ".project-identity.json"), // workspace root
  ];

  for (const c of candidates) {
    try {
      const raw = readFileSync(c, "utf8");
      const parsed = JSON.parse(raw) as {
        projectId?: string;
        packageName?: string;
        displayName?: string;
      };
      if (parsed.projectId && parsed.packageName && parsed.displayName) {
        return {
          projectId: parsed.projectId,
          packageName: parsed.packageName,
          displayName: parsed.displayName,
        };
      }
    } catch {
      // try next candidate
    }
  }

  // Hard-coded fallback so startup never fails if the identity file is absent.
  return {
    projectId: "medications",
    packageName: "medications",
    displayName: "Clinical Drug Guide — WA Health",
  };
}

const identity = loadProjectIdentity();

export const PROJECT_ID: string = identity.projectId;
export const DISPLAY_NAME: string = identity.displayName;
export const PACKAGE_NAME: string = identity.packageName;

export const isProduction: boolean = process.env["NODE_ENV"] === "production";
export const APP_ENV: string = process.env["NODE_ENV"] ?? "development";
