# Next Steps

## Completed

- Added a local environment check script using Node built-ins only.
- Added Node version guidance with `.nvmrc`.
- Added concise local setup documentation.
- Added this handover document.
- Added an environment report with package manager, lockfile, env var, identity, and third-party decision notes.
- Updated existing setup guidance to point at the new environment check and setup document.

## Files created

- `.nvmrc`: pins the local Node major version to `24`.
- `scripts/check-env.mjs`: local-only environment check with no cloud calls and no secret printing.
- `SETUP.md`: practical local setup and troubleshooting guide.
- `ENVIRONMENT_REPORT.md`: environment audit and future-service decision record.
- `NEXT_STEPS.md`: final handover and validation record.

## Files modified

- `package.json`: added `check:env`.
- `README.md`: added a pointer to `SETUP.md` and `npm run check:env`.
- `AGENTS.md`: added `npm run check:env` to setup/testing guidance.
- `.env.example`: clarified placeholder-only local/live/Docker variables.
- `.gitignore`: confirmed generated/local/secret files are ignored; additional stack cache entries may be present from prior hygiene work.

## Intentionally not changed

- No product features were added.
- No app architecture was redesigned.
- No dependencies were added or upgraded.
- No lockfiles were deleted or regenerated.
- No external resources, cloud services, hosted databases, auth providers, storage buckets, analytics, monitoring, domains, or billing-linked services were created.
- No deployment commands were run.
- No database sync, restore, migration, or destructive command was run.
- Pre-existing uncommitted script/package changes were preserved.

## Package manager and runtime

- Package manager: pnpm 11.1.1 for local workspace development.
- CI install: `pnpm install --frozen-lockfile` with `pnpm-lock.yaml` (the only lockfile).
- Node version: Node.js 24 or newer; `.nvmrc` pins `24`.
- Current inspected runtime: Node.js v24.15.0, npm 11.12.1, pnpm 11.1.1.

## Environment variables

Fixture local startup with `npm run dev`:

- No `.env` required.
- No database required.

Live API/local database startup:

- `DATABASE_URL`
- `PORT`
- `ADMIN_API_KEY`

Docker/self-hosting:

- `DOMAIN`
- `POSTGRES_PASSWORD`
- `ADMIN_API_KEY`
- `ALLOWED_ORIGINS` when required

Optional tooling variables:

- `PLAYWRIGHT_ALLOW_DOWNLOAD_FAILURE`
- `PLAYWRIGHT_FORCE_INSTALL`
- `AI_INTEGRATIONS_ANTHROPIC_BASE_URL`
- `AI_INTEGRATIONS_ANTHROPIC_API_KEY`
- test/report variables documented in `ENVIRONMENT_REPORT.md`

## Validation results

Validation results from this task:

| Command                          | Result | Classification | Notes                                                                                                                        |
| -------------------------------- | ------ | -------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `npm run check:env`              | Pass   | fixed          | New local environment check passed without printing secrets or contacting external services                                  |
| `pnpm install --frozen-lockfile` | Pass   | fixed          | Lockfile-respecting install reported the workspace was already up to date                                                    |
| `npm run format:check`           | Pass   | fixed          | Initially failed on new Markdown handover files; fixed by running the existing `npm run format`, then passed                 |
| `npm run lint`                   | Pass   | fixed          | Project audit, identity audit, and TypeScript checks passed                                                                  |
| `npm run test`                   | Pass   | fixed          | Scripts tests and API unit tests passed                                                                                      |
| `pnpm run build`                 | Pass   | fixed          | Typecheck and API build passed; generated `dist` remains ignored                                                             |
| `npm run check:quick`            | Pass   | fixed          | Port audit, Playwright browser check, audits, typecheck, unit tests, smoke, diagnostic, and layout-bug fixture checks passed |

## Remaining issues

- The worktree had pre-existing uncommitted changes before this task. Review them separately before staging or committing.
- Live API/database validation is not run by default because it requires an intentional `DATABASE_URL`.
- Future cloud/provider setup requires manual user decisions and was intentionally not performed.

## Commands for the user

These passed during this handover and can be rerun before committing environment changes:

```powershell
npm run check:env
pnpm install --frozen-lockfile
npm run format:check
npm run lint
npm run test
pnpm run build
npm run check:quick
```

## Recommended next development steps

- Review the pre-existing uncommitted changes separately from the environment stabilisation files.
- Commit environment-only changes as a focused commit after validation passes.
- Use `npm run check:env` before future Codex work to confirm the local workspace is coherent.
- Use `npm run check:quick` for routine validation and `npm run final:preflight` before major handoff or pull request work.

## Ready-to-paste Codex follow-up prompt

```text
Continue from the cleaned Medications local environment. First run `npm run check:env` and inspect `NEXT_STEPS.md` and `ENVIRONMENT_REPORT.md`. pnpm 11.1.1 is the only package manager; `pnpm-lock.yaml` is the only lockfile (CI uses `pnpm install --frozen-lockfile`). Use Node 24. Do not deploy, create cloud resources, modify database restore/sync logic, expose secrets, or run destructive commands. Keep fixture development on `npm run dev` at `http://127.0.0.1:8081/` unless the task explicitly requires the live API. Preserve pre-existing uncommitted changes unless explicitly asked to alter them. For routine validation, run `npm run check:quick`; for major handoff, run `npm run final:preflight`.
```
