# Master Drug Content Review Protocol

This protocol governs clinical content updates for the Clinical Drug Guide.

The canonical content target is `scripts/src/drugs-snapshot.json`. The database is a derived copy. Do not edit the database directly for content changes.

## Core Rule

Clinical facts must be source-backed before they are changed.

Do not change dosing, titration, maximum dose, contraindications, monitoring, indication tags, interactions, pregnancy or lactation advice, renal or hepatic advice, schedule, PBS/TGA/OFF status, or safety wording by AI judgement alone.

## Source Order

Use all three evidence layers, with strict weighting. Public Australian official sources remain the authority for exact regulatory and prescribing facts.

1. Primary: TGA ARTG, Australian Product Information, Consumer Medicine Information, PBS item/restriction data, and public regulator safety alerts.
2. Secondary: AMH/eTG/local guideline material only when supplied, publicly accessible, or clearly citable. Do not use second-hand fragments for exact dose, PBS, or regulatory edits unless verified against primary sources.
3. Tertiary: high-quality guidelines, regulator labels, systematic reviews, and major literature for side effects, risk profile, counselling, monitoring, mechanism, clinical pearls, and unresolved context.

Primary Australian evidence is required for changes to dose, titration, maximum dose, renal/hepatic adjustment, contraindications, pregnancy/lactation, schedule, PBS/TGA/OFF tags, formulation/access, authority wording, and safety-critical population advice.

Secondary or tertiary evidence can refine practical wording only when it is clearly marked and does not contradict Australian PI/PBS/TGA sources.

Do not reproduce full copyrighted PI/PBS text in the repo. Cache metadata, source IDs, exact URLs, checked dates, source limitations, and short claim summaries only.

## Required Workflow

0. Check appraiser coverage.
   - Run `pnpm run content:coverage` for all drugs or `pnpm run content:coverage -- --group <group>` for one batch.
   - Every snapshot slug must appear exactly once in appraiser coverage.
   - Coverage statuses are `needs-source-pack`, `blocked-source-gap`, `source-gap-scaffolded`, `source-ready-pending-appraiser`, `implemented`, `implemented-with-source-gap`, `edited`, `already-current`, and `blocked-appraiser-error`.
   - Source blockers must be actionable: missing TGA ARTG identity, missing Australian PI/CMI, missing PBS evidence or a documented PBS-not-applicable reason, search-only evidence, source records not yet claim-reviewed, stale sources, or an appraiser implementation error.
   - A `source-gap-scaffolded` drug has a durable source-gap record and next-source checklist, but it is not an implemented appraiser and must not generate clinical edits.

1. Create a source pack.
   - Cache metadata under `reports/source-cache/<slug>/source-cache.json`.
   - Store batch manifests under `reports/source-cache/<batch>/manifest.json`.
   - Record exact URLs, checked date, lookup term, source type, supports, and limitations.

2. Appraise the current entry.
   - Compare rapid summary, quick prescribing card, stats, risk profile, dosing/admin, formulation/access, indications/use, contraindications/populations, interactions, monitoring/cautions, clinical pearls, mechanism/pharmacokinetics, badges, patient-context metadata, and source rows.
   - Preserve useful content unless it is wrong, duplicated, unsupported, unsafe, unclear, or poorly placed.
   - Rewrite integrated rows rather than appending disconnected source facts.
   - Keep entries concise, high yield, and psychiatry/prescribing focused.

3. Generate proposed edits.
   - Write evidence and proposed edits to `reports/source-review-evidence.json`.
   - Every clinical or regulatory edit must include current text, proposed text, reason, source IDs, evidence type, confidence, risk level, and human-review status.
   - Mark unresolved issues as `needs-manual-source-review`; do not guess.

4. Apply only through the guarded path.
   - Dry-run: `pnpm run content:apply-proposed`
   - Write after review: `pnpm run content:apply-proposed -- --write`
   - The apply command must refuse mismatched current text, missing source IDs, invalid schema, invalid badge rules, or invalid patient metadata.

5. Validate before any database sync.
   - Run `pnpm run content:verify` for the fast content gate.
   - Run `pnpm run content:verify:full` before database sync or publishing.
   - Sync the database only after the snapshot passes and the target database is explicitly intentional.
   - Railway/production database changes require separate approval.

## Batch Order

Use this order because it prioritises high clinical risk and psychiatric usefulness:

1. `addiction`: Addiction Medicine.
2. `antidepressants`: Antidepressants.
3. `antipsychotics-lai`: Antipsychotics and LAIs.
4. `mood-stabilisers-anticonvulsants`: Mood stabilisers and clinically relevant anticonvulsants.
5. `adhd-stimulants`: ADHD and stimulant medicines.
6. `sedatives-acute-calming`: Sedatives, hypnotics, anxiolytics, and acute calming agents.
7. `high-risk-general`: opioids, anticoagulants, antiarrhythmics, diabetes medicines, antimicrobials, corticosteroids, and antidotes.
8. `remaining-general`: remaining general prescribing entries.

Every group uses the same command shape:

```powershell
pnpm run content:seed-batch -- --group <group> --mode sources
pnpm run content:seed-batch -- --group <group> --mode appraise
pnpm run content:seed-batch -- --group <group> --mode appraise --slugs <slug,list>
```

`sources` mode writes source metadata and manifests only. It never creates clinical or regulatory proposed edits.

`appraise` mode performs the Acamprosate/trial-style step for drugs that have curated exact source appraisal logic registered in `scripts/src/source-review-appraiser-registry.ts`: it extracts source-backed claims, compares them with current snapshot rows, writes exact before/after proposed edits, updates patient metadata where source-backed risk wording changes, and records source-review rows. It must not create edits from search-only source records. Batch reports must separate `source-seeded`, `edited`, `already-current`, `needs-source-pack`, `source-ready-pending-appraiser`, `blocked-source-gap`, `source-gap-scaffolded`, and `blocked-appraiser-error` status so source discovery is never mistaken for full appraisal. A single appraiser failure must be isolated to that drug and must not stop the rest of the batch from being appraised.

Source-gap scaffolds live outside the appraiser registry. They are allowed to record exact URLs, non-availability evidence, cancellation records, source limitations, and next required source work. They must not be added to `SOURCE_REVIEW_APPRAISERS` until the missing exact Australian source evidence exists and a real curated appraiser has been written.

An appraiser is only complete when it has exact public source records, source-backed claim extraction, before/after edits or a defensible already-current conclusion, patient metadata updates where risk wording changes, and a source-review row. Scaffolds with TODOs, placeholder URLs, or no source-review row must not be registered.

Use `pnpm run content:scaffold-appraiser -- --slug <slug>` to create a starter template for a future appraiser. The scaffold is written outside the registered source modules unless `--write` is supplied, and it must not be registered until exact public source URLs and source-backed edit logic replace all TODO placeholders.

## Category Completion

For future whole-category work, use the batch completion wrapper:

```powershell
pnpm run content:complete-batch -- --group <group>
pnpm run content:complete-batch -- --group <group> --write
pnpm run content:complete-batch -- --group <group> --write --full
```

Default mode is dry-run only. It runs batch appraise, writes source evidence/manifests, runs source-backed content review, runs proposed-edit dry-run, and writes `reports/batch-completion/<group>.json` plus `.md`. With `--write`, it applies only guarded proposed edits and runs the edited-drug verification gate. With `--full`, it also runs the full pre-publish content gate.

A category is complete when every record is either:

- `implemented`: exact source-backed real appraiser is registered.
- `source-gap-scaffolded`: non-mutating scaffold documents exact source blockers and next-source requirements.

The completion wrapper blocks on `needs-source-pack`, `blocked-source-gap`, `source-ready-pending-appraiser`, `implemented-with-source-gap`, and `blocked-appraiser-error`.

## Long-Term Coverage Reports

`content:coverage` writes:

- `reports/appraiser-coverage.json`
- `reports/appraiser-coverage.md`

These reports are the long-term handoff record for batch progress. They show which drugs are implemented, which have source packs but still need appraisers, which are blocked by source gaps, and which source records are stale under the 180-day source recheck policy.

Use source recheck to audit stale source records, source-gap scaffolds, and optional URL health:

```powershell
pnpm run content:source-recheck
pnpm run content:source-recheck -- --group <group>
pnpm run content:source-recheck -- --group <group> --check-urls
```

`--check-urls` is opt-in because external public sites can have transient downtime or block automated HEAD requests. A broken URL report is a maintenance signal, not permission to change clinical content without replacement source evidence.

## Three-Drug Editing Trial

The original focused source-backed trial remains available as a convenience command:

```powershell
pnpm run content:seed-trial -- --slugs naltrexone,bupropion-sr,methadone
pnpm run content:review
pnpm run content:apply-proposed
pnpm run content:verify:edited
```

The universal batch appraise path now uses the same principle:

```powershell
pnpm run content:seed-batch -- --group addiction --mode appraise --slugs naltrexone,bupropion-sr,methadone
```

The rule is identical for every group: exact evidence first, before/after proposed edits second, guarded apply third. Tests should enforce source-backed structure and safety, not old wording fixtures.

## Addiction Medicine Batch

Seed the current Addiction Medicine batch:

```powershell
pnpm run content:seed-batch -- --group addiction
pnpm run content:seed-batch -- --group addiction --mode appraise
pnpm run content:review
pnpm run content:apply-proposed
```

Apply only after source and clinical review:

```powershell
pnpm run content:apply-proposed -- --write
```

The current Addiction Medicine batch contains:

- `acamprosate`
- `buprenorphine-sl-depot`
- `buprenorphine-naloxone`
- `bupropion-sr`
- `disulfiram`
- `methadone`
- `naltrexone`
- `nicotine-gum`
- `nicotine-inhalator`
- `nicotine-lozenge`
- `nicotine-mouth-spray`
- `nicotine-patch`
- `nicotine-sublingual-tablet`
- `varenicline`

Prioritise opioid substitution dosing and safety, QTc/overdose risk, precipitated withdrawal, hepatic/renal contraindications, pregnancy/lactation, PBS/access restrictions, interaction warnings, nicotine formulation distinctions, counselling points, and patient-context metadata.

Current implemented Addiction appraisers:

- `acamprosate`
- `bupropion-sr`
- `methadone`
- `naltrexone`
- `nicotine-gum`
- `nicotine-inhalator`
- `nicotine-lozenge`
- `nicotine-mouth-spray`
- `nicotine-patch`
- `varenicline`

Current Addiction source gaps:

- `buprenorphine-sl-depot`
- `buprenorphine-naloxone`
- `disulfiram`
- `nicotine-sublingual-tablet`

## Acamprosate Stress-Test Standard

Acamprosate is the model entry for this workflow.

- Source pack: TGA ARTG, CAMPRAL Australian PI, PBS item, and public Australian alcohol-treatment guidance.
- Confirmed content areas: indication, dose, maximum dose, renal contraindication, severe hepatic contraindication, pregnancy/lactation, half-life, monitoring, interactions, PBS status, patient metadata, and clinical-place wording.
- Review rule: clinical-place statements must distinguish hepatic dysfunction where acamprosate may be useful from severe hepatic failure where it is contraindicated.
- Registry rule: Acamprosate must remain registered in the universal appraiser registry so batch reports count it as appraised/current rather than as a separate one-off exemplar.
- The same source-backed before/after standard applies to every later drug.

## Failure Modes To Guard Against

- Wrong or stale source: record checked date, exact URL, source type, and limitations.
- Brand/generic mismatch: separate product identity from class-wide claims.
- PBS/TGA overclaiming: never infer approval or subsidy from clinical wording.
- Dose drift: require source-backed before/after text for dose, titration, renal/hepatic, maximum-dose, and formulation edits.
- Patient-context drift: update metadata when source-backed risk wording changes.
- Badge overload: badge only decision-changing rows.
- Schema/layout breakage: validate every snapshot update and run UI/device checks.
- Database mismatch: snapshot is canonical; database sync comes later.
- False certainty: unresolved source gaps remain visible.
- Copyright overuse: cache metadata and short source notes, not full reproduced PI/PBS text.

## Required Checks

Run after each batch proposal and again after apply:

```powershell
pnpm run content:verify
pnpm run content:review
pnpm run drug:review
pnpm --filter @workspace/scripts run validate-drug-json -- scripts/src/drugs-snapshot.json
pnpm run badge:audit
pnpm run patient-context:audit
pnpm run audit
node .\scripts\run-local-checks.mjs fast
node .\scripts\run-local-checks.mjs design-bugs
node .\scripts\run-local-checks.mjs all-drugs
pnpm run content:verify:full
```

Passing these checks does not make the guide clinically authoritative. Human clinical review remains required before real-world prescribing reliance.

## Deprecated Legacy Commands

The old batch/AI content commands are intentionally excluded from this clean export. They are not approved content-editing or approval paths:

| Deprecated command | Replacement |
| --- | --- |
| `batch-convert` | source-backed source packs and proposed edits |
| `batch-review` | `content:review` |
| `batch-apply` | `content:apply-proposed` followed by guarded sync |
| `appraise-all-drugs` | source-backed review evidence |
| `fix-drug-consistency` | source-independent proposed edits through the guarded apply path |
