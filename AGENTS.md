# AGENTS.md

## Project overview

Medications is a local Clinical Drug Guide workspace. It serves a static clinical medication guide through an Express API, maintains a canonical drug snapshot, and includes source-backed content review tooling.

## Tech stack

- Runtime: Node.js 24+
- Language: TypeScript and JavaScript
- Package manager: pnpm 11.1.1 for local workspace development, with npm/package-lock compatibility for CI
- API/app: Express 5 serving a static SPA and JSON routes
- Database: PostgreSQL through Drizzle ORM
- Tests: Vitest and Playwright
- Build: TypeScript project references and esbuild

## Setup

Run commands from `C:\Dev\Apps\Medications`.

```powershell
npm ci
pnpm install
```

Copy `.env.example` to `.env` only for local runtime secrets. Keep `.env` ignored and never commit real values.

## Development

Use the guarded local fixture app:

```powershell
npm run dev
```

The fixture binds to `http://127.0.0.1:8081/` and verifies project identity before reporting success.

## Testing

Use fast checks during normal work:

```powershell
npm run check:quick
```

Use release-level checks before pull requests or major handoff:

```powershell
npm run final:preflight
```

Run identity and server checks before trusting browser output:

```powershell
npm run check:identity
npm run check:server-owner
npm run check:browser-preview
```

Use watch mode only for interactive local development:

```powershell
npm run test:watch
```

## Build

```powershell
npm run lint
npm run format:check
pnpm run typecheck
pnpm run build
```

`npm run lint` is the repository's static audit/typecheck gate. There is no separate ESLint configuration in this project.

## Coding standards

- Preserve the current workspace layout unless a task explicitly asks for a refactor.
- Keep runtime imports inside this repository.
- Prefer strict TypeScript types and existing helper modules.
- Do not use common default dev ports; use `.project-identity.json` and `scripts/local-dev-config.cjs`.
- Do not edit generated `dist`, Playwright reports, `test-results`, `node_modules`, `.local`, or generated report files.
- Preserve `reports/source-cache/**`; it is curated source evidence, not disposable output.

## Security rules

- Never commit secrets.
- Never print real environment variable values.
- Use `.env.example` for placeholders only.
- Do not commit `.env`, database dumps, local backups, private keys, tokens, or admin keys.
- Do not modify authentication, production deployment, or destructive database restore/sync logic without explicit approval unless the requested task requires it.

## Git workflow

- Work on feature branches after the first GitHub connection is created.
- Keep commits focused.
- Prefer clear commit messages.
- Do not force-push unless explicitly instructed.
- Do not reset, rebase, or delete history without explicit approval.
- A missing Git remote is valid before first connection; a wrong remote should be treated as a stop condition.

## Pull request expectations

- Summarise what changed.
- Include the exact tests and checks performed.
- Mention risks, assumptions, skipped checks, and follow-up work.
- Keep generated output out of the PR unless it is intentionally tracked source evidence.

## Project boundary

This Git root is the only editable scope. Do not edit sibling projects, parent folders, old clones, archive folders, quarantine folders, or cloud-synced duplicate repos from this repo. If identity, server ownership, browser preview identity, or contamination status is ambiguous, stop and report.
