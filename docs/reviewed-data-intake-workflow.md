# Reviewed Data Intake Workflow

This workflow is the safest way to change app data. It is designed for clinical or clinical-adjacent content where a bad edit can mislead users.

## Goal

Every proposed data change should move through the same gates:

1. Raw information is saved as source material.
2. The information is converted into the app structure.
3. The candidate is appraised for usefulness, source quality, safety, novelty, and structure fit.
4. The rewritten payload is validated against the same schema the API uses.
5. A reviewer approves, rejects, or marks it as needing more work.
6. Only approved, sourced, schema-valid candidates can be applied.

## Current App Structure

Each drug payload uses this shape:

- `name`, `class`, `subclass`, `category`, `accent`, `tag`, `schedule`
- `stats`: maximum 4 compact tiles
- `quick`: maximum 11 quick-reference rows
- `sections`: structured content rows grouped by section type

Use these section types where possible:

`summary`, `risk`, `dose`, `form`, `ind`, `evid`, `contra`, `inter`, `mon`, `pearl`, `spec`, `safe`, `sel`, `comp`, `src`

Approved clinical edits should include a `src` section so the app entry carries its source trail.

## Recommended Commands

The approved source-backed snapshot path is:

1. Seed or record source evidence.
2. Generate proposed edits.
3. Run `pnpm run content:verify`.
4. Apply proposed edits after review approval.
5. Run `pnpm run content:verify:full`.
6. Sync a database only after explicit approval and a confirmed target.

Check long-term appraiser coverage:

```powershell
pnpm run content:coverage
pnpm run content:coverage -- --group addiction
```

This writes `reports/appraiser-coverage.json` and `.md`. Each snapshot drug must appear exactly once with one of these statuses: `needs-source-pack`, `blocked-source-gap`, `source-gap-scaffolded`, `source-ready-pending-appraiser`, `implemented`, `implemented-with-source-gap`, `edited`, `already-current`, or `blocked-appraiser-error`. Coverage is a progress ledger; only implemented appraisers with the required source set can generate clinical edits. Blocked drugs must show actionable source work such as missing TGA ARTG identity, missing Australian PI/CMI, missing PBS item/restriction evidence or `pbs-not-listed-checked`, search-only evidence, source records not yet claim-reviewed, or stale source records beyond the recheck window. `source-gap-scaffolded` means the drug has durable source-gap notes and next required source work but no active clinical appraiser.

Create a candidate shell from a raw source file:

```powershell
pnpm --filter @workspace/scripts run intake:prepare -- --source "C:\path\source.txt" --name "Drug or topic name"
```

Validate a candidate:

```powershell
pnpm --filter @workspace/scripts run intake:validate -- data/intake/candidates/example.candidate.json
```

Run the full local snapshot review and source-gap ledger:

```powershell
pnpm run drug:review
```

This writes:

- `reports/full-drug-review.json`
- `reports/full-drug-review.md`
- `reports/source-review-ledger.json`
- `reports/unresolved-source-gaps.md`
- `reports/full-drug-content-review.json`
- `reports/full-drug-content-review.md`
- `reports/proposed-drug-snapshot-edits.json`
- `reports/source-cache-manifest.json`

The review is snapshot-first. It can apply source-independent structure fixes, but it must not change dosing, contraindications, monitoring, indication tags, interactions, pregnancy/lactation advice, renal/hepatic advice, schedule, PBS/TGA/OFF status, or safety wording unless public source evidence is recorded.

Use evidence layers in this order:

1. Primary Australian official sources for exact dose, max dose, contraindications, schedule, PBS/TGA/OFF tags, renal/hepatic advice, pregnancy/lactation advice, formulation/access, and safety-critical wording.
2. AMH/eTG/local guideline material when supplied, publicly accessible, or clearly citable; use it to refine clinical usefulness, not to override primary sources.
3. High-quality guidelines, regulator labels, reviews, and literature for side effects, monitoring, clinical pearls, mechanism, and broader context when Australian sources are incomplete.

Run only the source-backed content review gate:

```powershell
pnpm run content:review
```

Optional exact source evidence can be supplied in `reports/source-review-evidence.json`. Clinical and regulatory proposed edits in that file must reference source IDs. The content review rejects clinical or regulatory edits that lack source evidence.

Seed the first source-backed exemplar review for Acamprosate:

```powershell
pnpm run content:seed-acamprosate
pnpm run content:review
```

This writes cached source metadata and proposed edits to `reports/source-review-evidence.json` and `reports/source-cache/acamprosate/source-cache.json`. It does not edit `scripts/src/drugs-snapshot.json` or any database. The proposed edits stay pending until a human clinical review approves them.

Seed or appraise any source-backed batch:

```powershell
pnpm run content:seed-batch -- --group addiction --mode sources
pnpm run content:seed-batch -- --group addiction --mode appraise
pnpm run content:seed-batch -- --group addiction --mode appraise --slugs naltrexone,bupropion-sr,methadone
pnpm run content:review
```

`sources` mode writes source evidence for the group to `reports/source-review-evidence.json`, per-drug metadata caches under `reports/source-cache/<slug>/source-cache.json`, and a batch manifest at `reports/source-cache/<group>/manifest.json`. It never creates clinical or regulatory edits.

`appraise` mode uses the same command surface but asks the curated appraiser registry (`scripts/src/source-review-appraiser-registry.ts`) which slugs have exact source-backed before/after logic. It may create proposed edits, update the edited-drug manifest used by targeted layout checks, and mark each drug as `source-seeded`, `edited`, `already-current`, `needs-source-pack`, `source-ready-pending-appraiser`, `blocked-source-gap`, `source-gap-scaffolded`, or `blocked-appraiser-error`. Search-only or triage-only records remain discovery-only and must not be used for edits. Source-gap scaffolds are reported separately and cannot create clinical/regulatory proposed edits. If one drug appraiser fails because a row moved or a source claim cannot be matched, that drug is marked `blocked-appraiser-error` and the rest of the batch continues.

Create a future appraiser scaffold:

```powershell
pnpm run content:scaffold-appraiser -- --slug buprenorphine-naloxone
pnpm run content:scaffold-appraiser -- --slug buprenorphine-naloxone --write
```

The scaffold is a starting template only. It is not an approved appraiser until exact public source URLs, source claims, before/after edits, and source-review row logic are completed and registered.

Available phased review groups:

- `addiction`
- `antidepressants`
- `antipsychotics-lai`
- `mood-stabilisers-anticonvulsants`
- `adhd-stimulants`
- `sedatives-acute-calming`
- `high-risk-general`
- `remaining-general`

Each group uses the same source-first sequence:

```powershell
pnpm run content:seed-batch -- --group <group> --mode sources
pnpm run content:seed-batch -- --group <group> --mode appraise
pnpm run content:review
pnpm run content:apply-proposed
```

The batch seeder creates source metadata and review manifests in both modes. Only `appraise` mode can create clinical or regulatory proposed edits, and only where the repository has exact source-backed appraisal logic for that drug. Every proposed edit must carry exact source IDs, current text, proposed text, rationale, confidence, risk level, and human-review status.

For a future category run, use the completion wrapper first. It runs the standard appraise, review, and apply dry-run path, writes `reports/batch-completion/<group>.json` and `.md`, and stops before mutating the snapshot unless `--write` is supplied:

```powershell
pnpm run content:complete-batch -- --group <group>
pnpm run content:complete-batch -- --group <group> --write
pnpm run content:complete-batch -- --group <group> --write --full
```

Batch completion is operationally valid when every drug in the group is either `implemented` with a real appraiser or `source-gap-scaffolded` with explicit non-mutating blockers. The wrapper fails on `needs-source-pack`, `blocked-source-gap`, `source-ready-pending-appraiser`, `implemented-with-source-gap`, or `blocked-appraiser-error`.

Use the source recheck command to find stale source records, source-gap scaffolds, and optional broken URLs:

```powershell
pnpm run content:source-recheck
pnpm run content:source-recheck -- --group <group>
pnpm run content:source-recheck -- --group <group> --check-urls
```

URL checks are opt-in so the normal editing loop is not blocked by transient external-site failures.

Seed the focused three-drug source-backed editing trial:

```powershell
pnpm run content:seed-trial -- --slugs naltrexone,bupropion-sr,methadone
pnpm run content:review
pnpm run content:apply-proposed
```

This remains a focused convenience command for the original three-drug trial. The general batch path is now `content:seed-batch -- --group <group> --mode appraise`, which uses the same source-backed before/after principle. Do not use search-only records to create edits.

After clinical approval, dry-run and apply the proposed source-backed edits to the snapshot:

```powershell
pnpm run content:apply-proposed
pnpm run content:apply-proposed -- --write
```

The apply command validates every proposed edit against its recorded source IDs and the current snapshot text. It refuses to write if a row no longer matches the reviewed `currentText`.
Clinical or regulatory edits must leave the reviewed entry with a non-empty `src` section.

Run the fast content workflow gate:

```powershell
pnpm run content:verify
```

This runs source-review policy tests, intake candidate tests, drug contract tests, content review, proposed-edit dry-run, snapshot validation, badge audit, patient-context audit, project audit, and the fast design-bug guard.

Run the fast edited-drug workflow gate after a focused content pass:

```powershell
pnpm run content:verify:edited
```

This keeps the normal edit loop practical: source workflow unit tests, content review, proposed-edit dry-run, snapshot validation, badge audit, patient-context audit, project audit, and targeted mobile/tablet/desktop layout checks for recently edited drugs.

The targeted edited-drug layout check reads `reports/source-cache/edited-drugs-manifest.json`. Batch appraise mode writes that manifest with the edited slugs when edits exist, or the appraised slugs when a batch is already up to date. Current repository coverage is complete for future batch operation when `content:coverage` reports `implemented` or `source-gap-scaffolded` only. The current source-gap scaffolds are `alimemazine`, `levomepromazine`, and `edoxaban`; they must not be treated as clinical appraisers until exact public Australian source evidence becomes available.

Run the full content workflow gate before database sync or publishing:

```powershell
pnpm run content:verify:full
```

This includes the all-drug layout sweep across fixture data.

Minimal evidence file shape:

```json
{
  "evidenceVersion": 1,
  "sources": [
    {
      "sourceId": "acamprosate-tga-pi-2026-05-10",
      "drugSlug": "acamprosate",
      "sourceType": "tga-pi",
      "title": "Acamprosate Product Information",
      "url": "https://example.gov/source",
      "checkedAt": "2026-05-10",
      "lookupTerm": "acamprosate",
      "supports": ["slug:acamprosate", "schedule", "contraindications"],
      "limitations": []
    }
  ],
  "proposedEdits": []
}
```

## Deprecated Legacy Commands

The previous batch/AI content pipeline is not included in this clean export. These commands are no longer exposed through package scripts and must not be used as approved content-editing paths:

| Deprecated command | Reason | Replacement |
| --- | --- | --- |
| `batch-convert` | AI conversion is not source evidence. | `content:seed-batch` + source-backed proposed edits |
| `batch-review` | Review HTML predates source-backed edit gates. | `content:review` |
| `batch-apply` | Direct API writes bypass snapshot-first validation. | `content:apply-proposed` then guarded DB/API sync |
| `appraise-all-drugs` | AI-only appraisal cannot approve clinical facts. | `content:review` with evidence records |
| `fix-drug-consistency` | Direct snapshot writes bypass proposed-edit review. | source-independent proposed edits through `content:apply-proposed` |

The permanent review protocol is in `docs/master-drug-content-review-protocol.md`. Follow it for all future medication batches.

Run the all-drug layout sweep:

```powershell
pnpm run drug:review:e2e
```

This loads every local snapshot drug at mobile, tablet, and desktop widths using fixture data. It checks hero badges, schedule badges, sections, section navigation, badge clipping, console errors, and horizontal overflow.

Dry-run an apply:

```powershell
pnpm --filter @workspace/scripts run intake:apply -- --file data/intake/candidates/example.candidate.json --dry-run
```

Refresh a local database from the reviewed snapshot:

```powershell
$env:DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/clinical_drug_guide"
pnpm run db:sync-local -- --write
```

The sync command validates the snapshot, creates a JSON backup under `data/backups`, refreshes in a transaction, and refuses obvious hosted database URLs unless explicitly overridden. Do not use this command against Railway or production unless that has been separately approved.

Apply to a local API after approval:

```powershell
$env:ADMIN_API_KEY = "your-admin-key"
pnpm --filter @workspace/scripts run intake:apply -- --file data/intake/candidates/example.candidate.json --apply --api-url http://localhost:8080
```

Apply to Railway after approval:

```powershell
$env:ADMIN_API_KEY = "your-railway-admin-key"
pnpm --filter @workspace/scripts run intake:apply -- --file data/intake/candidates/example.candidate.json --apply --api-url https://api-server.up.railway.app
```

## Approval Rules

A candidate will not apply unless:

- `status` is `approved`
- `decision` is `add`, `add_after_rewrite`, or `merge_with_existing`
- a valid `payload` is present
- there is at least one source reference
- there are no unresolved `requiredVerification` items
- appraisal confidence is not `low`
- overall appraisal score is at least 3 out of 5
- payload passes the API Zod schema and renderer-aware lint checks
- approved payload includes a `src` section
- high-risk candidates name a `clinicalReviewer`

## Decision Meanings

- `add`: new, useful, source-supported information ready to add
- `add_after_rewrite`: useful source material that has been rewritten into the app structure
- `merge_with_existing`: improves an existing entry without replacing useful existing content unnecessarily
- `reject_duplicate`: already covered by the app
- `reject_unsupported`: not source-supported enough to add
- `reject_low_value`: technically true or plausible, but not useful enough for this app
- `needs_human_review`: cannot be safely decided yet

## How To Use AI Safely

AI can help convert, organise, critique, and rewrite source material, but the candidate file is the control point. Ask the AI to produce:

- the proposed `payload`
- source references and uncertainty notes
- a short appraisal
- a decision reason
- unresolved verification items

Then run `intake:validate`. If validation fails, fix the candidate rather than forcing it into the database.

## Content Change Checklist

Before any content change is applied:

- source evidence is recorded with exact URL, checked date, source type, supports, and limitations
- proposed edit has current text, proposed text, reason, source IDs, confidence, risk level, and human-review flag
- snapshot schema validation passes
- badge rules pass
- patient-context metadata rules pass
- fast design-bug checks pass
- full all-drug layout checks pass before database sync
- database sync is not run unless the target database is explicit and intentional

## Production Rule

Never edit the production database directly for content changes unless you already have:

- a candidate file
- a backup or rollback path
- a dry-run pass
- a successful API apply
- a quick browser/API smoke test after the change
