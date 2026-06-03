import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { deflateRawSync } from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "../..");
const OUT_DIR = path.resolve(ROOT, "tmp/review-bundle/latest");
const CONTEXT_NAME = "medications-review-context.md";
const ZIP_NAME = "medications-review-bundle.zip";
const MANIFEST_NAME = "manifest.json";
const MANIFEST_MD_NAME = "REVIEW_MANIFEST.md";
const MAX_CONTEXT_BYTES = 2 * 1024 * 1024;
const MAX_CONTEXT_FILE_BYTES = 70 * 1024;
const MAX_DIFF_BYTES = 350 * 1024;
const MAX_ZIP_BYTES = 20 * 1024 * 1024;

interface BundleFile {
  relPath: string;
  originalBytes: number;
  redactedBytes: number;
  sha256: string;
  content: string;
}

interface ZipEntry {
  name: string;
  content: Buffer;
}

interface ReviewManifest {
  generatedAt: string;
  repository: string;
  root: string;
  git: {
    branch: string;
    commit: string;
    dirty: boolean;
    status: string[];
  };
  outputs: {
    contextMarkdown: string;
    reviewZip: string;
    manifestJson: string;
  };
  safetyRules: {
    source: string;
    redaction: string;
    excluded: string[];
    maxContextBytes: number;
    maxZipBytes: number;
  };
  included: {
    fileCount: number;
    originalBytes: number;
    redactedBytes: number;
    largestFiles: Array<{ path: string; bytes: number }>;
  };
  verification: {
    contextBytes: number;
    zipBytes: number;
    zipSha256: string;
    zipEntryCount: number;
    checks: string[];
  };
}

const EXCLUDED_PATH_PARTS = new Set([
  ".cache",
  ".git",
  ".local",
  ".next",
  ".nuxt",
  ".pnpm-store",
  ".tools",
  ".turbo",
  ".vite",
  ".vitest",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "out-tsc",
  "output",
  "playwright-report",
  "test-results",
  "tmp",
]);

const EXCLUDED_EXTENSIONS = new Set([
  ".backup",
  ".crt",
  ".db",
  ".dump",
  ".enc",
  ".gif",
  ".gz",
  ".ico",
  ".jpeg",
  ".jpg",
  ".key",
  ".log",
  ".p12",
  ".pem",
  ".pfx",
  ".png",
  ".sqlite",
  ".sqlite3",
  ".tsbuildinfo",
  ".webp",
  ".woff",
  ".woff2",
  ".zip",
]);

const GENERATED_REPORTS = [
  /^reports\/appraiser-coverage\./,
  /^reports\/appraiser-coverage\//,
  /^reports\/badge-audit\./,
  /^reports\/csp-readiness-audit\./,
  /^reports\/full-drug-content-review\./,
  /^reports\/patient-context-review\./,
  /^reports\/proposed-drug-snapshot-edits\.json$/,
  /^reports\/local-check-timings\.json$/,
  /^reports\/local-check-timings\.jsonl$/,
  /^reports\/source-cache-manifest\.json$/,
  /^reports\/source-review-apply\.json$/,
  /^reports\/unresolved-source-gaps\.md$/,
];

const CONTEXT_PRIORITY = [
  "AGENTS.md",
  "README.md",
  "SETUP.md",
  "package.json",
  "scripts/package.json",
  ".gitignore",
  ".project-identity.json",
  "docs/project-structure.md",
  "docs/current-design-system.md",
  "docs/reviewed-data-intake-workflow.md",
  "docs/master-drug-content-review-protocol.md",
  "artifacts/api-server/src/app.ts",
  "artifacts/api-server/src/routes/drugs.ts",
  "artifacts/api-server/src/drug-schema.ts",
  "artifacts/api-server/static/drug-guide.js",
  "artifacts/api-server/static/drug-guide.css",
  "scripts/run-local-checks.mjs",
  "scripts/src/project-audit.ts",
  "scripts/src/export-review-bundle.ts",
];

function rel(pathValue: string): string {
  return path.relative(ROOT, pathValue).replace(/\\/g, "/");
}

function runGit(args: string[], fallback = ""): string {
  try {
    return execFileSync("git", args, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trimEnd();
  } catch {
    return fallback;
  }
}

function trackedFiles(): string[] {
  const output = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: ROOT },
  );
  return output
    .toString("utf8")
    .split("\0")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
}

function isExcluded(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, "/");
  const parts = normalized.split("/");
  if (
    parts.some(
      (part) =>
        EXCLUDED_PATH_PARTS.has(part) || part.startsWith("playwright-report"),
    )
  )
    return true;
  if (/^\.env(?:\.|$)/.test(normalized) && normalized !== ".env.example")
    return true;
  if (/\.sql(?:\.gz)?$/i.test(normalized) && !normalized.startsWith("deploy/"))
    return true;
  if (GENERATED_REPORTS.some((pattern) => pattern.test(normalized)))
    return true;
  return EXCLUDED_EXTENSIONS.has(path.extname(normalized).toLowerCase());
}

function looksBinary(buffer: Buffer): boolean {
  return buffer.includes(0);
}

function redact(text: string): string {
  return text
    .replace(
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
      "[REDACTED PRIVATE KEY]",
    )
    .replace(
      /([a-z][a-z0-9+.-]*:\/\/)([^\/\s:@]+):([^\/\s:@]+)@/gi,
      "$1<redacted>@",
    )
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/gi, "$1 <redacted>")
    .replace(
      /\b(?:sk|rk|pk|ghp|github_pat|glpat)-[A-Za-z0-9_=-]{20,}\b/g,
      "<redacted-token>",
    )
    .replace(
      /\b([A-Z0-9_]*(?:ADMIN_API_KEY|API_KEY|AUTH_TOKEN|CLIENT_SECRET|DATABASE_URL|JWT_SECRET|PASSWORD|PRIVATE_KEY|SECRET|TOKEN)[A-Z0-9_]*)(\s*[:=]\s*)(["']?)([^"',\s}#]+)(["']?)/gi,
      "$1$2$3<redacted>$5",
    )
    .replace(
      /(["']?(?:adminApiKey|apiKey|authToken|clientSecret|databaseUrl|jwtSecret|password|privateKey|secret|token)["']?\s*:\s*)(["'])([^"']+)(["'])/gi,
      "$1$2<redacted>$4",
    );
}

function highConfidenceSecretLeak(text: string): string | undefined {
  const checks: Array<{ name: string; pattern: RegExp }> = [
    {
      name: "private key block",
      pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    },
    {
      name: "API token",
      pattern: /\b(?:sk|rk|ghp|github_pat|glpat)-[A-Za-z0-9_=-]{20,}\b/,
    },
    {
      name: "Bearer token",
      pattern: /\bBearer\s+(?!<redacted>)[A-Za-z0-9._~+/=-]{24,}/i,
    },
    {
      name: "credentialed URL",
      pattern: /[a-z][a-z0-9+.-]*:\/\/(?!<redacted>@)[^\/\s:@]+:[^\/\s:@]+@/i,
    },
  ];

  for (const check of checks) {
    if (check.pattern.test(text)) return check.name;
  }
  return undefined;
}

function loadBundleFiles(paths: string[]): BundleFile[] {
  const files: BundleFile[] = [];
  for (const relPath of paths) {
    if (isExcluded(relPath)) continue;
    const absPath = path.resolve(ROOT, relPath);
    if (
      !absPath.startsWith(`${ROOT}${path.sep}`) ||
      !existsSync(absPath) ||
      !statSync(absPath).isFile()
    )
      continue;
    const raw = readFileSync(absPath);
    if (looksBinary(raw)) continue;
    const text = raw.toString("utf8");
    const content = redact(text);
    const leak = highConfidenceSecretLeak(content);
    if (leak) {
      throw new Error(
        `Refusing to export ${relPath}: high-confidence ${leak} remained after redaction.`,
      );
    }
    const contentBuffer = Buffer.from(content, "utf8");
    files.push({
      relPath,
      originalBytes: raw.byteLength,
      redactedBytes: contentBuffer.byteLength,
      sha256: createHash("sha256").update(contentBuffer).digest("hex"),
      content,
    });
  }
  return files.sort((a, b) => a.relPath.localeCompare(b.relPath));
}

function languageFor(relPath: string): string {
  const ext = path.extname(relPath).toLowerCase();
  if (ext === ".ts" || ext === ".tsx") return "ts";
  if (ext === ".js" || ext === ".cjs" || ext === ".mjs") return "js";
  if (ext === ".json") return "json";
  if (ext === ".md") return "md";
  if (ext === ".ps1") return "powershell";
  if (ext === ".yml" || ext === ".yaml") return "yaml";
  if (ext === ".css") return "css";
  if (ext === ".html") return "html";
  if (ext === ".sql") return "sql";
  return "";
}

function truncateUtf8(text: string, maxBytes: number): string {
  const buffer = Buffer.from(text, "utf8");
  if (buffer.byteLength <= maxBytes) return text;
  return `${buffer
    .subarray(0, maxBytes)
    .toString("utf8")
    .replace(/\uFFFD+$/u, "")}\n\n[truncated at ${maxBytes} bytes]\n`;
}

function selectedContextFiles(
  files: BundleFile[],
  changedFiles: string[],
): BundleFile[] {
  const byPath = new Map(files.map((file) => [file.relPath, file]));
  const selected = new Set<string>();
  for (const relPath of CONTEXT_PRIORITY) {
    if (byPath.has(relPath)) selected.add(relPath);
  }
  for (const relPath of changedFiles) {
    if (byPath.has(relPath)) selected.add(relPath);
  }
  return [...selected]
    .map((relPath) => byPath.get(relPath))
    .filter((file): file is BundleFile => Boolean(file));
}

function renderContext(
  files: BundleFile[],
  manifestSeed: Omit<ReviewManifest, "verification">,
): string {
  const changedFiles = runGit(["diff", "--name-only"])
    .split(/\r?\n/)
    .filter(Boolean);
  const diff = redact(runGit(["diff", "--", "."], ""));
  const diffText = diff
    ? truncateUtf8(diff, MAX_DIFF_BYTES)
    : "No unstaged tracked-file diff.\n";
  const statusLines = manifestSeed.git.status.length
    ? manifestSeed.git.status.map((line) => `- ${line}`).join("\n")
    : "- clean";
  const largestLines = manifestSeed.included.largestFiles
    .map((file) => `- ${file.path} (${file.bytes} bytes)`)
    .join("\n");
  const fileList = files
    .map((file) => `- ${file.relPath} (${file.redactedBytes} bytes)`)
    .join("\n");
  const selectedFiles = selectedContextFiles(files, changedFiles);
  const sections: string[] = [
    `# Medications Review Context`,
    ``,
    `Generated: ${manifestSeed.generatedAt}`,
    `Repository: ${manifestSeed.repository}`,
    `Branch: ${manifestSeed.git.branch}`,
    `Commit: ${manifestSeed.git.commit}`,
    `Dirty: ${manifestSeed.git.dirty ? "yes" : "no"}`,
    ``,
    `This Markdown export is redacted and intentionally concise. The ZIP generated beside it contains the full redacted tracked-file bundle.`,
    ``,
    `## Safety Rules`,
    ``,
    `- Source: ${manifestSeed.safetyRules.source}`,
    `- Redaction: ${manifestSeed.safetyRules.redaction}`,
    `- Context limit: ${manifestSeed.safetyRules.maxContextBytes} bytes`,
    `- ZIP limit: ${manifestSeed.safetyRules.maxZipBytes} bytes`,
    `- Exclusions: ${manifestSeed.safetyRules.excluded.join("; ")}`,
    ``,
    `## Git Status`,
    ``,
    statusLines,
    ``,
    `## Included File Summary`,
    ``,
    `Files: ${manifestSeed.included.fileCount}`,
    `Original bytes: ${manifestSeed.included.originalBytes}`,
    `Redacted bytes: ${manifestSeed.included.redactedBytes}`,
    ``,
    `Largest files:`,
    ``,
    largestLines,
    ``,
    `## File List`,
    ``,
    fileList,
    ``,
    `## Current Diff`,
    ``,
    "```diff",
    diffText,
    "```",
  ];

  for (const file of selectedFiles) {
    const body = truncateUtf8(file.content, MAX_CONTEXT_FILE_BYTES);
    sections.push(
      ``,
      `## ${file.relPath}`,
      ``,
      `Original bytes: ${file.originalBytes}; redacted bytes: ${file.redactedBytes}; sha256: ${file.sha256}`,
      ``,
      `\`\`\`${languageFor(file.relPath)}`,
      body,
      "```",
    );
  }

  return truncateUtf8(sections.join("\n"), MAX_CONTEXT_BYTES);
}

function renderManifestMarkdown(
  manifest: Omit<ReviewManifest, "verification">,
): string {
  const status = manifest.git.status.length
    ? manifest.git.status.map((line) => `- ${line}`).join("\n")
    : "- clean";
  const largest = manifest.included.largestFiles
    .map((file) => `- ${file.path} (${file.bytes} bytes)`)
    .join("\n");
  return `# Review Bundle Manifest

Generated: ${manifest.generatedAt}
Repository: ${manifest.repository}
Branch: ${manifest.git.branch}
Commit: ${manifest.git.commit}
Dirty: ${manifest.git.dirty ? "yes" : "no"}

## Outputs

- Context Markdown: ${manifest.outputs.contextMarkdown}
- Review ZIP: ${manifest.outputs.reviewZip}
- Manifest JSON: ${manifest.outputs.manifestJson}

## Safety

- Source: ${manifest.safetyRules.source}
- Redaction: ${manifest.safetyRules.redaction}
- Excluded: ${manifest.safetyRules.excluded.join("; ")}
- Max context bytes: ${manifest.safetyRules.maxContextBytes}
- Max ZIP bytes: ${manifest.safetyRules.maxZipBytes}

## Included

- Files: ${manifest.included.fileCount}
- Original bytes: ${manifest.included.originalBytes}
- Redacted bytes: ${manifest.included.redactedBytes}

Largest files:

${largest}

## Git Status

${status}
`;
}

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let value = i;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[i] = value >>> 0;
  }
  return table;
})();

function dosDateTime(date = new Date()): { date: number; time: number } {
  const year = Math.max(date.getFullYear(), 1980);
  return {
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    time:
      (date.getHours() << 11) |
      (date.getMinutes() << 5) |
      Math.floor(date.getSeconds() / 2),
  };
}

function u16(value: number): Buffer {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16LE(value);
  return buffer;
}

function u32(value: number): Buffer {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value >>> 0);
  return buffer;
}

function zip(entries: ZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  const stamp = dosDateTime();

  for (const entry of entries) {
    const name = entry.name.replace(/\\/g, "/");
    if (path.isAbsolute(name) || name.split("/").includes("..")) {
      throw new Error(`Unsafe ZIP entry path: ${entry.name}`);
    }
    const nameBuffer = Buffer.from(name, "utf8");
    const compressed = deflateRawSync(entry.content, { level: 9 });
    const checksum = crc32(entry.content);
    const flags = 0x0800;
    const compression = 8;

    const localHeader = Buffer.concat([
      u32(0x04034b50),
      u16(20),
      u16(flags),
      u16(compression),
      u16(stamp.time),
      u16(stamp.date),
      u32(checksum),
      u32(compressed.byteLength),
      u32(entry.content.byteLength),
      u16(nameBuffer.byteLength),
      u16(0),
      nameBuffer,
    ]);
    localParts.push(localHeader, compressed);

    const centralHeader = Buffer.concat([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(flags),
      u16(compression),
      u16(stamp.time),
      u16(stamp.date),
      u32(checksum),
      u32(compressed.byteLength),
      u32(entry.content.byteLength),
      u16(nameBuffer.byteLength),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      nameBuffer,
    ]);
    centralParts.push(centralHeader);
    offset += localHeader.byteLength + compressed.byteLength;
  }

  const central = Buffer.concat(centralParts);
  const endOfCentralDirectory = Buffer.concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(central.byteLength),
    u32(offset),
    u16(0),
  ]);
  return Buffer.concat([...localParts, central, endOfCentralDirectory]);
}

function zipEntryCount(buffer: Buffer): number {
  for (let i = buffer.byteLength - 22; i >= 0; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50)
      return buffer.readUInt16LE(i + 10);
  }
  throw new Error("ZIP end-of-central-directory record was not found.");
}

function verifyOutput(
  context: string,
  zipBuffer: Buffer,
  files: BundleFile[],
): { checks: string[]; entryCount: number } {
  const checks: string[] = [];
  const contextBytes = Buffer.byteLength(context, "utf8");
  const entryCount = zipEntryCount(zipBuffer);
  if (contextBytes <= 0 || contextBytes > MAX_CONTEXT_BYTES)
    throw new Error(`Context size is outside bounds: ${contextBytes}`);
  checks.push(`context-size<=${MAX_CONTEXT_BYTES}`);
  if (zipBuffer.byteLength <= 0 || zipBuffer.byteLength > MAX_ZIP_BYTES)
    throw new Error(`ZIP size is outside bounds: ${zipBuffer.byteLength}`);
  checks.push(`zip-size<=${MAX_ZIP_BYTES}`);
  if (entryCount !== files.length + 3)
    throw new Error(
      `ZIP entry count mismatch: expected ${files.length + 3}, got ${entryCount}`,
    );
  checks.push("zip-entry-count");
  const leak = highConfidenceSecretLeak(context);
  if (leak) throw new Error(`Context still contains high-confidence ${leak}.`);
  checks.push("context-secret-scan");
  for (const file of files) {
    if (isExcluded(file.relPath))
      throw new Error(`Excluded path reached bundle: ${file.relPath}`);
    if (highConfidenceSecretLeak(file.content))
      throw new Error(
        `Redacted file still contains high-confidence secret: ${file.relPath}`,
      );
  }
  checks.push("bundle-secret-scan");
  checks.push("git-visible-files-only");
  return { checks, entryCount };
}

function buildManifestSeed(
  files: BundleFile[],
): Omit<ReviewManifest, "verification"> {
  const branch = runGit(["branch", "--show-current"], "(detached)");
  const commit = runGit(["rev-parse", "--short=12", "HEAD"], "unknown");
  const status = runGit(["status", "--short"], "")
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean);
  const largestFiles = [...files]
    .sort((a, b) => b.redactedBytes - a.redactedBytes)
    .slice(0, 12)
    .map((file) => ({ path: file.relPath, bytes: file.redactedBytes }));

  return {
    generatedAt: new Date().toISOString(),
    repository: "Medications / Clinical Drug Guide",
    root: ROOT,
    git: {
      branch,
      commit,
      dirty: status.length > 0,
      status,
    },
    outputs: {
      contextMarkdown: rel(path.resolve(OUT_DIR, CONTEXT_NAME)),
      reviewZip: rel(path.resolve(OUT_DIR, ZIP_NAME)),
      manifestJson: rel(path.resolve(OUT_DIR, MANIFEST_NAME)),
    },
    safetyRules: {
      source:
        "Tracked files plus non-ignored untracked files from git ls-files, read from the current working tree.",
      redaction:
        "Secret-looking assignments, bearer/basic credentials, private-key blocks, known API-token prefixes, and credentialed URLs are replaced before writing Markdown or ZIP entries.",
      excluded: [
        "ignored/local directories such as .git, .local, node_modules, dist, coverage, test-results, playwright reports, output, and tmp",
        "local env files except .env.example",
        "database dumps/backups outside deploy/*.sql",
        "binary/archive/certificate/key/log/build-info extensions",
        "generated review/audit reports that are intentionally ignored",
      ],
      maxContextBytes: MAX_CONTEXT_BYTES,
      maxZipBytes: MAX_ZIP_BYTES,
    },
    included: {
      fileCount: files.length,
      originalBytes: files.reduce((sum, file) => sum + file.originalBytes, 0),
      redactedBytes: files.reduce((sum, file) => sum + file.redactedBytes, 0),
      largestFiles,
    },
  };
}

function runCli(): void {
  const allTracked = trackedFiles();
  const files = loadBundleFiles(allTracked);
  const manifestSeed = buildManifestSeed(files);
  const context = renderContext(files, manifestSeed);
  const manifestMarkdown = renderManifestMarkdown(manifestSeed);
  const seedJson = `${JSON.stringify(manifestSeed, null, 2)}\n`;
  const entries: ZipEntry[] = [
    { name: MANIFEST_MD_NAME, content: Buffer.from(manifestMarkdown, "utf8") },
    { name: "REVIEW_MANIFEST.json", content: Buffer.from(seedJson, "utf8") },
    { name: "REVIEW_CONTEXT.md", content: Buffer.from(context, "utf8") },
    ...files.map((file) => ({
      name: `repo/${file.relPath}`,
      content: Buffer.from(file.content, "utf8"),
    })),
  ];
  const zipBuffer = zip(entries);
  const verified = verifyOutput(context, zipBuffer, files);
  const zipSha256 = createHash("sha256").update(zipBuffer).digest("hex");
  const manifest: ReviewManifest = {
    ...manifestSeed,
    verification: {
      contextBytes: Buffer.byteLength(context, "utf8"),
      zipBytes: zipBuffer.byteLength,
      zipSha256,
      zipEntryCount: verified.entryCount,
      checks: verified.checks,
    },
  };

  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(path.resolve(OUT_DIR, CONTEXT_NAME), context, "utf8");
  writeFileSync(path.resolve(OUT_DIR, ZIP_NAME), zipBuffer);
  writeFileSync(
    path.resolve(OUT_DIR, MANIFEST_NAME),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );

  console.log(
    [
      "Review bundle export complete.",
      `  Context Markdown : ${manifest.outputs.contextMarkdown} (${manifest.verification.contextBytes} bytes)`,
      `  Review ZIP       : ${manifest.outputs.reviewZip} (${manifest.verification.zipBytes} bytes)`,
      `  Manifest JSON    : ${manifest.outputs.manifestJson}`,
      `  Files included   : ${manifest.included.fileCount}`,
      `  ZIP sha256       : ${manifest.verification.zipSha256}`,
      `  Checks           : ${manifest.verification.checks.join(", ")}`,
    ].join("\n"),
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runCli();
}
