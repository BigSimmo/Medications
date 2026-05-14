# Medication App

Clean standalone export of the Medication App / Clinical Drug Guide.

This repository is the clean standalone source tree at:

`C:\Users\joshs\OneDrive\Documents\Medication-App-Clean`

The older zip export at `C:\Users\joshs\Downloads\prescribing-main.zip` was inspected but not used as the source of truth because it lacks the newer source-backed content workflow and appraiser system.

## What This Contains

- Express API server and static Clinical Drug Guide SPA in `artifacts/api-server`.
- Canonical medication snapshot in `scripts/src/drugs-snapshot.json`.
- Shared database/API schema packages in `lib`.
- Source-backed content review, appraiser, badge, patient-context, and layout QA scripts in `scripts`.
- Public source cache metadata in `reports/source-cache` and current source evidence in `reports/source-review-evidence.json`.

## What Was Excluded

- Placeholder React frontend and mockup sandbox app roots.
- `node_modules`, `.git`, build outputs, test outputs, logs, database dumps, and generated audit reports.
- GitHub auto-push and remote database sync helper scripts.
- Legacy AI/batch content pipeline implementation files.

## Install

`npm ci` is the recommended clean install path for GitHub Actions and final local preflight checks. `pnpm install` remains supported for local workspace development.

```powershell
npm ci
pnpm install
```

## Run The App

Fixture browser tests do not need a database. The live API server requires PostgreSQL via `DATABASE_URL`.

```powershell
$env:DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/clinical_drug_guide"
$env:ADMIN_API_KEY = "replace-with-a-local-secret"
pnpm --filter @workspace/api-server run dev
```

Open: http://localhost:8080/api/

## Load Local Database From Snapshot

Use only with an intentional local database target.

```powershell
$env:DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/clinical_drug_guide"
pnpm run db:sync-local -- --write
```

## Core Checks

```powershell
npm run final:preflight
npm run check
npm run test:ui
pnpm run identity:audit
pnpm run content:coverage
pnpm run content:verify
pnpm run typecheck
pnpm run build
node .\scripts\run-local-checks.mjs design-bugs
node .\scripts\run-local-checks.mjs all-drugs
pnpm --filter @workspace/api-server run test:unit
```

## Content Workflow

Use the source-backed snapshot workflow only:

```powershell
pnpm run content:coverage -- --group addiction
pnpm run content:seed-batch -- --group addiction --mode appraise
pnpm run content:review
pnpm run content:apply-proposed
pnpm run content:apply-proposed -- --write
pnpm run content:verify:edited
pnpm run content:verify:full
```

No database sync or production write is part of content editing.
