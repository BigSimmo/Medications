# Medications

Clean standalone export of the Medications / Clinical Drug Guide.

The Windows workstation route is locked to `C:\Dev\Apps\Medications`. Isolated Cloud/Linux/macOS clones use checkout identity and the [repository-owned portable workflow](docs/portable-workflow.md); they do not weaken that workstation boundary. Operate only in the verified task checkout.

## Table Of Contents

- [Setup Guide](SETUP.md)
- [Install](#install)
- [Run The App](#run-the-app)
- [Repository And Runtime Guardrails](#repository-and-runtime-guardrails)
- [Core Checks](#core-checks)
- [Contribution Workflow](#contribution-workflow)
- [Content Workflow](#content-workflow)
- [Current Design Source Of Truth](#current-design-source-of-truth)
- [Railway Deployment](#railway-deployment)
- [Review Export](#review-export)
- [GitHub Preparation](#github-preparation)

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

## Current Design Source Of Truth

For UI/CSS cleanup, use `docs/current-design-system.md` as the canonical current-state design reference. The rendered Clinical Drug Guide app is the source of truth; historical mockups, old prompt output, and earlier "premium/polish/final" notes are deprecated when they conflict with that document or the current app.

Do not introduce a new visual style, palette, trend, or component language during consolidation unless the change is explicitly requested.

## What Was Excluded

- Historical placeholder React frontend and mockup sandbox app roots. These were excluded during repository extraction and are not active design sources.
- `node_modules`, build outputs, test outputs, logs, database dumps, and generated audit reports.
- Auto-push hooks, custom publish scripts, database dumps, generated outputs, and local-only secrets.
- Legacy AI/batch content pipeline implementation files.

## Install

Use Node.js 24 or newer. pnpm 11.1.1 is declared in `package.json` and used by Docker builds. `npm ci` is the recommended clean install path for GitHub Actions and final local preflight checks; `pnpm install` remains supported for local workspace development.

```powershell
npm ci
pnpm install
```

For local runtime secrets, copy `.env.example` to `.env` and replace the placeholder values only on your machine. Do not commit `.env` or real database/admin credentials.

See `SETUP.md` for the concise local setup, environment, and troubleshooting guide. Run `npm run check:env` to verify the local environment before starting new work.

## Run The App

The commands below select the exact-root PowerShell guard on Windows and the repository-owned portable fixture guard on Linux/macOS. For an explicitly selected portable preview on any host, run `npm run check:checkout`, then `npm run preview:cloud`; use `npm run preview:guard` before relying on a browser. The fixture route needs no install, `.env`, live API, database or provider. Loopback links belong to the execution host; see [Cloud exposure and workflow contracts](docs/portable-workflow.md) before sharing a host preview URL.

For local browser review, use the guarded fixture server. It binds only to `127.0.0.1:8081`, checks the repository boundary first, refuses a wrong app on the port, and verifies the Clinical Drug Guide identity before reporting success.

```powershell
npm run dev
```

Use the link printed after the guard succeeds.

Identity endpoint: http://127.0.0.1:8081/__app-identity.json

To verify and print the app link before sharing it:

```powershell
npm run app:link
```

For a specific medicine page:

```powershell
npm run app:link -- -Slug acamprosate
```

To start the guarded fixture app if needed, verify the identity, and print the app link in one command:

```powershell
npm run app:run -- -Slug acamprosate
```

Use this `app:run` flow for Codex requests such as “run”, “show me”, “generate link”, or “app link”. Codex should not trust an already-open browser tab until `npm run app:link` or `npm run app:run` confirms the repository boundary, port ownership, app identity, health endpoint, drug count, and local address.

`npm run dev` is the conventional alias for the guarded local fixture app. `npm run dev:safe` remains available and runs the same guard sequence explicitly.

Runtime readiness endpoints:

- `GET /api/healthz`
- `GET /api/readyz`
- `GET /api/livez`
- `GET /api/metrics`

If a stale wrong local dev server is occupying the project port, stop only a clearly local dev process and restart this project with:

```powershell
npm run dev:safe:stop-wrong
```

The live API server requires PostgreSQL via `DATABASE_URL`. `ADMIN_API_KEY` controls write access:
set it for mutable environments; omit it for read-only operation.

```powershell
$env:DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/clinical_drug_guide"
# Optional for read-only mode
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

## Railway Deployment

Railway deployment is configured with `railway.toml` and the committed Dockerfile. Use `docs/railway-deployment.md` for required variables, first-run database behavior, and post-deploy checks.

## Repository And Runtime Guardrails

The Windows workstation root is pinned in `.project-boundary.json` and checked by the PowerShell guard scripts below. Cloud clones use `check:checkout`, `preview:cloud` and `preview:guard`; the remaining Windows-only cleanup/assert commands are not Cloud setup prerequisites.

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
npm run check:branch:fast
npm run check:changed
npm run check:full
npm run check:safe
npm run test:ui:safe
npm run final:preflight:safe
```

Generated Playwright reports are cleared before each local Playwright run and receive a `project-identity.json` file with the tested URL, project id, display name, command, and timestamp.
Local check timings are written to `reports/local-check-timings.json` after every `scripts/run-local-checks.mjs` mode, with recent run history retained in `reports/local-check-timings.jsonl`.
Local check modes use a repo-local `.local/local-checks.lock` because Playwright fixture ports are fixed by project identity; wait for an active check to finish before starting another one.
`npm run check:branch:fast` is for follow-up work on `codex/backup`, `codex/local-backup`, `codex/spark`, and `codex/temporary` branches and runs deterministic guardrails (branch policy, project identity, dev-server ownership, and cross-project references) without Playwright/browser steps.
The port audit tolerates the same-project `C:\\Dev\\Apps\\Medications-main-check` verification sibling, but still fails if a live listener or unrelated sibling owns a Medications port.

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
npm run publish:readiness
npm run setup:root-lock
npm run verify:ci
npm run check:env
npm run check:quick
npm run check:branch:fast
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

See `docs/production-readiness.md` for the staged publish gate and operational rationale.

## Review Export

Generate a ChatGPT-ready review bundle from tracked and non-ignored working-tree files:

```powershell
npm run export:review-bundle
```

The command writes `tmp/review-bundle/latest/medications-review-context.md`, `tmp/review-bundle/latest/medications-review-bundle.zip`, and `tmp/review-bundle/latest/manifest.json`. The export redacts secret-looking values, excludes ignored/local/generated files such as `.env`, `node_modules`, `dist`, coverage, Playwright output, database dumps, logs, and generated review reports, and verifies the ZIP/context sizes before reporting success.

## GitHub Preparation

This workspace is already a Git repository on `main`. Confirm the remote before pushing:

```powershell
git status --short --branch
git remote -v
```

The current expected remote is:

```text
https://github.com/BigSimmo/Medications.git
```

If this clone ever needs to be connected to a different empty GitHub repository, update the remote intentionally:

```powershell
git remote set-url origin <new-repository-url>
git remote -v
```

Recommended repository:

- Name: `medications`
- Visibility: private
- Default branch: `main`
- Description: `Clinical Drug Guide and medication content review workspace`

If starting from a fresh local folder with no remote, connect with ordinary Git commands:

```powershell
git remote add origin https://github.com/BigSimmo/Medications.git
git remote -v
git push -u origin main
```

Do not use custom publish scripts. Before pushing GitHub-facing changes, run:

```powershell
npm run setup:root-lock
npm run verify:ci
```

`npm run setup:root-lock` writes the local root lock and installs this repository's managed `.git/hooks/pre-push` wrapper. The tracked guard lives in `scripts/git-pre-push-guard.cjs`.

`npm run verify:ci` runs the deterministic Medications stamp gate: identity/server/cross-project checks, `lint`, and unit tests. It fails fast when tracked files are dirty, and writes `.local/verify-ci-stamp.json` only when the tracked worktree is clean and the current `HEAD` passes. The pre-push guard blocks pushes involving `main`; feature-branch pushes reuse a fresh matching stamp for the current `HEAD` and rerun `verify:ci` when the stamp is missing, stale, mismatched, dirty, or forced with `MEDICATIONS_FORCE_PRE_PUSH_VERIFY=1`. Full pre-push output is written to `.local/pre-push-verify.log`. Keep browser gates such as `check:fast` and `final:preflight` separate from pre-push so local pushes do not inherit Playwright/proof-port flakiness.

The GitHub Actions workflow runs `npm ci`, `npm audit --omit=dev --audit-level=moderate`, `npm run verify:ci`, and a Docker image build plus `/api/healthz` smoke. Browser/Playwright gates such as `check:fast` and `final:preflight` stay outside the required PR workflow; run them locally when UI or browser behavior changes need that coverage.
Keep `pnpm-lock.yaml` for local workspace installs and `package-lock.json` for CI compatibility.

Troubleshooting:

- If `npm run dev` reports the port is occupied, use `npm run dev:safe:stop-wrong` only after confirming the process is a local dev server for this project.
- If browser checks cannot install Playwright browsers in a restricted environment, set `PLAYWRIGHT_ALLOW_DOWNLOAD_FAILURE=1` only for that constrained run and note that browser coverage was skipped.
- If identity or boundary checks fail, stop and verify the selected host route: exact Windows workstation root, or the approved real checkout for portable Cloud work.

## Contribution Workflow

- Work on focused branches.
- Keep commits small and descriptive.
- On follow-up branches (`codex/backup`, `codex/local-backup`, `codex/spark`, `codex/temporary`), run `npm run check:branch:fast` before routine commits and `npm run check:quick` on other branches.
- Run `npm run verify:ci` before pushing feature branches.
- Run `npm run verify:ci` before opening a pull request or release-level handoff.
- Run `npm run final:preflight` only when UI or browser behavior changes need local Playwright coverage.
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

Edited-drug layout checks use deterministic default slugs unless `EDITED_DRUG_SLUGS` is set. Content workflows that intentionally want to use `reports/source-cache/edited-drugs-manifest.json` can opt in with `LOCAL_CHECK_USE_EDITED_DRUG_MANIFEST=1`.

No database sync or production write is part of content editing.

## Repository-owned local workflow

`app:run` and `app:guard` select the Windows workstation or portable host route. `audit:local-apps` now reports identity/configuration for this checkout only; it makes no shared-registry claim. The tracked `workflow:*` helpers require no sibling `.local-dev` directory or registration script. See [portable workflow](docs/portable-workflow.md) for exact commands and Cloud preview exposure.
