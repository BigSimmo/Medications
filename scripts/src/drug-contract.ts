/**
 * Shared contract + lint module for drug entry validation.
 *
 * Exports:
 *   - drugCreateSchema  — real server Zod schema (re-exported from drug-schema.ts)
 *   - loadRendererConstants() — parsed renderer + schema constants (memoised)
 *   - Violation           — { field, msg } type
 *   - lintEntry(drug)    — 9-rule contract+lint check returning Violation[]
 *
 * Both validate-drug-json.ts and check-drug-entry.ts import from here so that
 * any future schema or renderer change is a single-file update.
 *
 * Checks performed (in order):
 *   1. Zod drugCreateSchema  — the real server schema
 *   2. Schedule allowlist    — must be UNSCHEDULED or one of S2|S3|…|S10
 *   3. Accent palette        — must be a renderer C_* palette hex
 *   4. Stat cap              — ≤ STAT_CAP tiles
 *   5. Quick cap             — ≤ QUICK_CAP rows
 *   6. Section type          — must be a known SEC_CLS code
 *   7. Severity placement    — prefixes only in render-eligible sections
 *   8. Severity word         — word must be a recognised pill style
 *   9. Tags placement        — only on ind rows; only PBS|TGA|OFF
 *   10. Placeholder text     — no TODO/TBD/FIXME style placeholder rows
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { drugCreateSchema } from "../../artifacts/api-server/src/drug-schema.js";
import { parseRenderer, parseSchema } from "./regen-converter-docs.js";
import {
  indicationTagSet,
  isKnownSeverityWord,
  scheduleBadgeSet,
  severityRenderSectionSet,
} from "./badge-policy.js";

export { drugCreateSchema };

const ROOT = resolve(import.meta.dirname, "../..");
const JS_PATH = resolve(ROOT, "artifacts/api-server/static/drug-guide.js");
const DRUGS_TS_PATH = resolve(ROOT, "artifacts/api-server/src/routes/drugs.ts");
const DRUG_SCHEMA_TS_PATH = resolve(ROOT, "artifacts/api-server/src/drug-schema.ts");

// ─── Violation type ───────────────────────────────────────────────────────

export interface Violation {
  field: string;
  msg: string;
}

// ─── Renderer + schema constants ──────────────────────────────────────────

export interface RendererConstants {
  SECTION_CODES: Set<string>;
  CANONICAL_ORDER: string[];
  SCHEDULE_CODES: Set<string>;
  PALETTE_HEXES: Set<string>;
  SEVERITY_WORDS: Set<string>;
  SEVERITY_TYPES: Set<string>;
  TAGS_ALLOWLIST: Set<string>;
  STAT_CAP: number;
  QUICK_CAP: number;
}

let _constants: RendererConstants | null = null;

export function loadRendererConstants(): RendererConstants {
  if (_constants) return _constants;

  const RENDERER = parseRenderer(readFileSync(JS_PATH, "utf8"));
  const SCHEMA = parseSchema(
    readFileSync(DRUG_SCHEMA_TS_PATH, "utf8") + "\n" + readFileSync(DRUGS_TS_PATH, "utf8"),
  );

  // ─── Startup drift guard ──────────────────────────────────────────────
  // Verify parseSchema() still agrees with the real drugCreateSchema shape.
  // Catches drift between the regex-based parser and the actual Zod object
  // without requiring a local hand-maintained mirror.
  const expected = SCHEMA.topLevel.map((f) => f.name).sort();
  const actual = Object.keys(drugCreateSchema.shape).sort();
  const missing = expected.filter((f) => !actual.includes(f));
  const extra = actual.filter((f) => !expected.includes(f));
  if (missing.length || extra.length) {
    console.error(
      `FATAL: parseSchema() result drifted from the real drugCreateSchema in drug-schema.ts. ` +
        `Missing in parsed: [${missing.join(", ")}]. Extra in parsed: [${extra.join(", ")}]. ` +
        `Update regen-converter-docs.ts parseSchema() to match the real schema.`,
    );
    process.exit(2);
  }

  const SECTION_CODES = new Set(RENDERER.sectionCodes.map((s) => s.code));
  const CANONICAL_ORDER = RENDERER.sectionCodes.map((s) => s.code);
  const SCHEDULE_CODES = scheduleBadgeSet();
  const PALETTE_HEXES = new Set(RENDERER.palette.map((p) => p.hex.toLowerCase()));
  if (RENDERER.addictionAccent) PALETTE_HEXES.add(RENDERER.addictionAccent.toLowerCase());
  const SEVERITY_WORDS = new Set(RENDERER.severityWords.map((s) => s.word));
  const SEVERITY_TYPES = new Set(RENDERER.severityEligibleTypes);
  const TAGS_ALLOWLIST = indicationTagSet();
  const STAT_CAP = SCHEMA.statCap;
  const QUICK_CAP = SCHEMA.quickCap;

  _constants = {
    SECTION_CODES,
    CANONICAL_ORDER,
    SCHEDULE_CODES,
    PALETTE_HEXES,
    SEVERITY_WORDS,
    SEVERITY_TYPES,
    TAGS_ALLOWLIST,
    STAT_CAP,
    QUICK_CAP,
  };
  return _constants;
}

// ─── Severity prefix regex ────────────────────────────────────────────────
// Matches "WORD — body" (em-dash, en-dash, or ASCII hyphen).

const SEVERITY_PREFIX_RE = /^([A-Z][A-Z -]+)\s+[—–-]\s+/;
const PLACEHOLDER_RE = /\b(?:TBD|TODO|FIXME|PLACEHOLDER|REPLACE ME|N\/A\?)\b/i;

// ─── 9-rule contract + lint check ────────────────────────────────────────

export function lintEntry(drug: unknown): Violation[] {
  const {
    SECTION_CODES,
    SCHEDULE_CODES,
    PALETTE_HEXES,
    SEVERITY_WORDS,
    TAGS_ALLOWLIST,
    STAT_CAP,
    QUICK_CAP,
  } = loadRendererConstants();

  const violations: Violation[] = [];

  // 1. Real server Zod schema (drugCreateSchema from artifacts/api-server/src/drug-schema.ts)
  const parsed = drugCreateSchema.safeParse(drug);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      violations.push({
        field: issue.path.join(".") || "<root>",
        msg: issue.message,
      });
    }
  }

  // From here work with the raw value (Zod issues already captured above).
  const d = drug as Record<string, unknown>;

  // 2. Schedule allowlist
  if (typeof d.schedule === "string" && d.schedule && !SCHEDULE_CODES.has(d.schedule)) {
    violations.push({
      field: "schedule",
      msg: `"${d.schedule}" is not a valid schedule — expected one of: ${[...SCHEDULE_CODES].join(", ")}.`,
    });
  }

  // 3. Accent palette
  if (typeof d.accent === "string" && d.accent && !PALETTE_HEXES.has(d.accent.toLowerCase())) {
    violations.push({
      field: "accent",
      msg:
        `${d.accent} is not in the renderer C_* palette ` +
        `(${[...PALETTE_HEXES].slice(0, 6).join(", ")}…). ` +
        `Use the closest palette hex.`,
    });
  }

  // 4. Stat cap
  if (Array.isArray(d.stats) && d.stats.length > STAT_CAP) {
    violations.push({
      field: "stats",
      msg: `has ${d.stats.length} tiles — server caps at ${STAT_CAP}.`,
    });
  }

  // 5. Quick cap
  if (Array.isArray(d.quick) && d.quick.length > QUICK_CAP) {
    violations.push({
      field: "quick",
      msg: `has ${d.quick.length} rows — server caps at ${QUICK_CAP}.`,
    });
  }

  // 6–9. Section-level checks
  if (Array.isArray(d.sections)) {
    for (const sec of d.sections as Array<Record<string, unknown>>) {
      const secType = typeof sec.type === "string" ? sec.type : "";
      const secTitle = typeof sec.title === "string" ? sec.title : "(unknown)";

      // 6. Section type allowlist
      if (secType && !SECTION_CODES.has(secType)) {
        violations.push({
          field: `section type`,
          msg: `"${secTitle}" has unknown type "${secType}" — allowed: ${[...SECTION_CODES].join(", ")}.`,
        });
      }

      if (!Array.isArray(sec.rows)) continue;

      for (const row of sec.rows as Array<Record<string, unknown>>) {
        const rowKey = typeof row.key === "string" ? row.key : "(unknown)";
        const rowVal = typeof row.val === "string" ? row.val : "";

        // 10. Placeholder text
        if (PLACEHOLDER_RE.test(rowKey) || PLACEHOLDER_RE.test(rowVal)) {
          violations.push({
            field: `${secType}/${rowKey}`,
            msg: `row "${rowKey}" contains placeholder text. Replace it with reviewed content or remove the row.`,
          });
        }

        // 7–8. Severity prefix placement + word allowlist
        const m = rowVal.match(SEVERITY_PREFIX_RE);
        if (m) {
          if (!severityRenderSectionSet().has(secType)) {
            violations.push({
              field: `${secType}/${rowKey}`,
              msg:
                `row "${rowKey}" in "${secTitle}" (type ${secType}) has severity prefix ` +
                `"${m[1]} —" but severity prefixes are only rendered in: ` +
                `${[...severityRenderSectionSet()].join(", ")}.`,
            });
          } else if (!SEVERITY_WORDS.has(m[1]) || !isKnownSeverityWord(m[1])) {
            violations.push({
              field: `${secType}/${rowKey}`,
              msg:
                `row "${rowKey}" uses unrecognised severity word "${m[1]}" — ` +
                `will not render as a styled pill. Recognised: ${[...SEVERITY_WORDS].join(", ")}.`,
            });
          }
        }

        // 9. Tags placement
        if (Array.isArray(row.tags) && row.tags.length > 0) {
          if (secType !== "ind") {
            violations.push({
              field: `${secType}/${rowKey}`,
              msg:
                `row "${rowKey}" in "${secTitle}" (type ${secType}) carries ` +
                `tags ${JSON.stringify(row.tags)} — tags are only allowed on ind sections.`,
            });
          } else {
            for (const t of row.tags as string[]) {
              if (!TAGS_ALLOWLIST.has(t)) {
                violations.push({
                  field: `${secType}/${rowKey}`,
                  msg: `row "${rowKey}" tag "${t}" is not in the allowlist {${[...TAGS_ALLOWLIST].join(", ")}}.`,
                });
              }
            }
          }
        }
      }
    }
  }

  return violations;
}
