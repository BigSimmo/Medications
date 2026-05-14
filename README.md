# Medication App

Clean standalone export of the Medication App / Clinical Drug Guide.

This repository is the clean standalone source tree at:

`C:\Dev\Apps\Medication-App-Clean`

This is the only active working copy. Old OneDrive copies are archival after quarantine and must not be used for Git or app server work.

## What This Contains

- Express API server and static Clinical Drug Guide SPA in `artifacts/api-server`.
- Canonical medication snapshot in `scripts/src/drugs-snapshot.json`.
- Shared database/API schema packages in `lib`.
- Source-backed content review, appraiser, badge, patient-context, and layout QA scripts in `scripts`.
- Public source cache metadata in `reports/source-cache` and current source evidence in `reports/source-review-evidence.json`.

## What Was Excluded

- Placeholder React frontend and mockup sandbox app roots.
- `node_modules`, `.git`, build outputs, test outputs, logs, database dumps, and generated audit reports.
- Auto-push hooks, database dumps, generated outputs, and local-only secrets.
- Legacy AI/batch content pipeline implementation files.

## Install

`npm ci` is the recommended clean install path for GitHub Actions and final local preflight checks. `pnpm install` remains supported for local workspace development.

```powershell
npm ci
pnpm install
```

## Run The App

For local browser review, use the guarded fixture server. It binds only to `127.0.0.1:8081`, checks the repository boundary first, refuses a wrong app on the port, and verifies the Clinical Drug Guide identity before reporting success.

```powershell
npm run dev:safe
```

Open: http://127.0.0.1:8081/

If a stale wrong local dev server is occupying the project port, stop only a clearly local dev process and restart this project with:

```powershell
npm run dev:safe:stop-wrong
```

The live API server requires PostgreSQL via `DATABASE_URL` and an explicit `ADMIN_API_KEY`.

```powershell
$env:DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/clinical_drug_guide"
$env:ADMIN_API_KEY = "replace-with-a-local-secret"
pnpm --filter @workspace/api-server run dev
```

Open: http://localhost:8080/api/

## Repository And Runtime Guardrails

The active standalone root is pinned in `.project-boundary.json` and checked by the guard scripts in `scripts/`.

```powershell
npm run assert:project
npm run ensure:port
npm run assert:local-app
npm run clean:local-artifacts
```

Use the safe command variants for local work when you want fail-fast protection before checks:

```powershell
npm run check:quick
npm run check:changed
npm run check:full
npm run check:safe
npm run test:ui:safe
npm run final:preflight:safe
```

Generated Playwright reports are cleared before each local Playwright run and receive a `project-identity.json` file with the tested URL, project id, display name, command, and timestamp.
Local check timings are written to `reports/local-check-timings.json` after every `scripts/run-local-checks.mjs` mode.

To open only this project folder in VS Code:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\open-project.ps1
```

## Load Local Database From Snapshot

Use only with an intentional local database target.

```powershell
$env:DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/clinical_drug_guide"
pnpm run db:sync-local -- --write
```

## Core Checks

```powershell
npm run assert:project
npm run check:quick
npm run check:changed
npm run check:full
npm run final:preflight
npm run final:preflight:safe
npm run check
npm run check:safe
npm run test:ui
npm run test:ui:safe
npm run repo:audit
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
