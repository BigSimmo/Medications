# Medications

Clean standalone export of the Medications / Clinical Drug Guide.

This repository is the clean standalone source tree at:

`C:\Dev\Apps\Medications`

This is the only active working copy. Do not run Git, app servers, tests, or Codex work from copied, cloud-synced, archive, or sibling folders.

## What This Contains

- Express API server and static Clinical Drug Guide SPA in `artifacts/api-server`.
- Canonical medication snapshot in `scripts/src/drugs-snapshot.json`.
- Shared database/API schema packages in `lib`.
- Source-backed content review, appraiser, badge, patient-context, and layout QA scripts in `scripts`.
- Public source cache metadata in `reports/source-cache` and current source evidence in `reports/source-review-evidence.json`.

## Root Structure

This is a pnpm workspace repository, not a single-package app root.

- Root `package.json`: orchestration scripts, project identity guards, and workspace membership.
- `artifacts/api-server`: deployable Express API and static Clinical Drug Guide app.
- `lib/api-spec`, `lib/api-client-react`, `lib/api-zod`, `lib/db`: shared schema, generated API clients, and database package.
- `scripts`: maintenance, source-review, audit, content, and local-development guard tooling.
- `.project-identity.json`: committed app identity, package-manager expectation, local port map, and browser identity contract.
- `.project-boundary.json`: machine-specific active-root guard for this cleaned repository.

The repository intentionally keeps both `pnpm-lock.yaml` and `package-lock.json`: pnpm is the local workspace package manager, while `npm ci` is supported for CI/final-preflight compatibility.

See `docs/project-structure.md` for the detailed folder boundary map and the
long-term cleanup recommendation.

## What Was Excluded

- Placeholder React frontend and mockup sandbox app roots.
- `node_modules`, build outputs, test outputs, logs, database dumps, and generated audit reports.
- Auto-push hooks, custom publish scripts, database dumps, generated outputs, and local-only secrets.
- Legacy AI/batch content pipeline implementation files.

## Install

Use Node.js 24 or newer. pnpm 11.1.1 is declared in `package.json` and used by Docker builds. `npm ci` is the recommended clean install path for GitHub Actions and final local preflight checks; `pnpm install` remains supported for local workspace development.

```powershell
npm ci
pnpm install
```

## Run The App

For local browser review, use the guarded fixture server. It binds only to `127.0.0.1:8081`, checks the repository boundary first, refuses a wrong app on the port, and verifies the Clinical Drug Guide identity before reporting success.

```powershell
npm run dev
```

Open: http://127.0.0.1:8081/

Identity endpoint: http://127.0.0.1:8081/__app-identity.json

`npm run dev` is the conventional alias for the guarded local fixture app. `npm run dev:safe` remains available and runs the same guard sequence explicitly.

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

After `pnpm run build`, the production API/static bundle can be started with:

```powershell
npm run start
```

For a local production-style preview that builds first and then starts the API bundle:

```powershell
npm run preview
```

## Repository And Runtime Guardrails

The active standalone root is pinned in `.project-boundary.json` and checked by the guard scripts in `scripts/`.

```powershell
npm run audit:workspace
npm run audit:ports
npm run assert:boundary
npm run assert:project
npm run ensure:port
npm run assert:local-app
npm run clean:local-artifacts
```

`npm run assert:project` verifies both the repository boundary and the running browser app identity. Use `npm run assert:boundary` for a root-only check.

The port source of truth is `.project-identity.json`, exposed to scripts by `scripts/local-dev-config.cjs`. Playwright and proof servers use fixed fixture ports and identity checks instead of defaulting to `5173`, `3000`, or `4173`.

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

See `docs/port-isolation.md` for the assigned local ports and collision procedure.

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

Backup and restore helpers are explicit PowerShell commands. Restore remains destructive and requires the script's confirmation flag.

```powershell
npm run db:backup
npm run db:restore -- -DumpPath "<path-to-backup.sql>" -ConfirmRestore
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
npm run test
npm run test:watch
npm run lint
npm run format:check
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

## GitHub Preparation

This workspace is ready to connect to a new private GitHub repository, but no remote is required for local development.

Recommended repository:

- Name: `medications`
- Visibility: private
- Default branch: `main`
- Description: `Clinical Drug Guide and medication content review workspace`

After creating an empty GitHub repository, connect and push with ordinary Git commands:

```powershell
git remote add origin https://github.com/BigSimmo/Medications.git
git remote -v
git push -u origin main
```

Do not use custom publish scripts. Before the first push, run:

```powershell
npm run audit:workspace
npm run repo:audit
npm run check:quick
npm run final:preflight
```

The GitHub Actions workflow runs `npm ci`, `npm audit --audit-level=moderate`, and `npm run final:preflight`.
Keep `pnpm-lock.yaml` for local workspace installs and `package-lock.json` for CI compatibility.

## Contribution Workflow

- Work on focused branches.
- Keep commits small and descriptive.
- Run `npm run check:quick` before routine commits.
- Run `npm run final:preflight` before opening a pull request or pushing release-level changes.
- Never commit `.env` files, generated reports, database dumps, local backups, or build outputs.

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
