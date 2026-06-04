# AGENTS.md

## Dependency shortcut

When the user types exactly `dependency` as the entire task message, after trimming surrounding whitespace, treat it as a shortcut for safe dependency maintenance. This is a Codex chat shortcut, not an app feature, script, automation, or CI workflow.

Goal:
Update direct project dependencies to the newest stable compatible versions, regenerate the existing lockfile, identify source/config/test code that relies on old dependency behavior, make the smallest safe compatibility changes, and verify the result. Do not rewrite the project, switch package managers, discard user work, commit, push, deploy, or run destructive cleanup without explicit confirmation.

Start with read-only inspection:

- Check branch, upstream, worktrees, recent relevant history, and `git status`.
- If on `main`, `master`, `develop`, `release/*`, or another protected/base branch, create/switch to `codex/dependency-maintenance` before editing, if safe.
- Inspect manifests, lockfiles, package-manager config, runtime/toolchain files, workspace layout, CI config, scripts, and documented checks.
- Detect repo-local install/dev/test/build/watch/server processes that could race dependency updates.
- Preserve all existing staged, unstaged, and untracked user work.

Package-manager rules:

- Use the package manager already used by the repo: npm, pnpm, yarn, bun, pip, poetry, uv, cargo, go, bundler, gradle, maven, dotnet, or equivalent.
- Do not switch package managers or create a new lockfile type.
- Respect engines, runtime versions, lockfiles, workspaces, wrappers, and repo conventions.
- In monorepos or polyglot repos, update each ecosystem through its native workspace-aware workflow.

Dependency update rules:

- Identify outdated direct production and development dependencies.
- Compare both manifest ranges and locked/installed versions against latest stable compatible releases.
- Treat “outdated packages found” exit codes as normal where applicable.
- Avoid prerelease, alpha, beta, canary, rc, next, nightly, and experimental versions unless the stable channel points there and explain why.
- Do not use force or legacy flags that bypass peer, engine, resolver, or lockfile integrity checks unless explicitly approved.
- Do not run forced audit fixes or broad destructive codemods.
- If latest is incompatible, use the newest compatible version and document why.
- Group risky updates coherently, such as framework plus plugins, test runner plus coverage, lint core plus plugins, or runtime plus adapter packages.

Compatibility audit:

- For every major update and every core framework/runtime/build/test/lint/UI/database update, inspect release notes, migration guides, peer ranges, engines, and changelogs when available.
- Search source, tests, scripts, config, and CI for imports, APIs, CLI flags, config keys, environment variables, plugin names, generated types, or file paths tied to changed dependencies.
- If old dependency behavior is used, make the smallest safe migration that preserves behavior.
- If migration is large, risky, architectural, or product-affecting, stop after discovery and provide a concrete fix plan with affected files, package versions, sequence, and verification commands.
- Add or adjust focused tests only when needed to prove migrated behavior.

Generated and sensitive files:

- Do not intentionally keep dependency directories, build outputs, caches, logs, local state, test artifacts, browser artifacts, `.env*`, secrets, keys, tokens, credentials, or machine-local config.
- Manifest and existing lockfile changes are allowed.

Verification:

- Run a cheap baseline first when useful to distinguish pre-existing failures.
- After updates, run install/dependency validation, then relevant lint, type check, tests, build, smoke/UI/a11y, codegen, integration checks, or equivalent.
- For frontend/browser-facing changes, run browser/UI verification when framework, bundler, router, styling, test runner, or browser automation changed.
- If a check fails, fix dependency-related breakage and rerun the smallest failing check before broader checks.
- Run non-mutating audit/vulnerability checks when available.
- Confirm no repo-owned dev server, watcher, or temporary process was left running unless requested.

Final response for `dependency` must include:

- Branch and worktree state.
- Package manager, runtime, manifests, and lockfiles detected.
- Outdated dependencies found.
- Dependencies updated, old version -> new version.
- Dependencies not updated and why.
- Files changed.
- Compatibility migrations and old APIs found/fixed.
- Checks run and results.
- Checks not run and why.
- Audit/vulnerability summary.
- Generated/untracked files left behind.
- Branch movement, external repo changes, or process cleanup observed.
- Risks or follow-up work.
- Confirmation that no commit or push was made unless explicitly requested.

After setup:

- Verify root `AGENTS.md` contains exactly one `## Dependency shortcut` section.
- Show the final diff for `AGENTS.md`.
- Summarize what changed.
- Confirm no dependency update, install, test, build, audit, commit, or push was performed.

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
npm run check:env
```

Copy `.env.example` to `.env` only for local runtime secrets. Keep `.env` ignored and never commit real values.
Keep both `package-lock.json` and `pnpm-lock.yaml` unless the lockfile strategy is intentionally changed.

## Development

Use the guarded local fixture app:

```powershell
npm run dev
```

The fixture binds to `http://127.0.0.1:8081/` and verifies project identity before reporting success.

For user requests such as “run”, “start app”, “open app”, “app link”, “generate link”, “show me”, or any equivalent request for the local app URL, start or verify the guarded local app before answering:

```powershell
npm run app:run
```

For a specific medicine page, pass the slug:

```powershell
npm run app:run -- -Slug acamprosate
```

`npm run app:run` uses this project's reserved local address, `http://127.0.0.1:8081/`, starts the fixture server if it is not running, and then prints the verified link. Only return or use the link after the command confirms the repository boundary, port ownership, app identity, health endpoint, drug index count, and local address.

If port `8081` is occupied by the wrong project, do not trust or use that server. Report the conflict. Use `npm run dev:safe:stop-wrong` only if the user explicitly approves stopping the wrong local dev server.

If the user asks for browser/UI work but forgets to say “run”, verify the active preview first:

```powershell
npm run app:link -- -Slug acamprosate
```

Do not trust an already-open browser tab until `npm run app:link` or `npm run app:run` confirms the expected Medications identity.

## Testing

Use fast checks during normal work:

```powershell
npm run check:env
npm run check:quick
```

Use release-level checks before pull requests or major handoff:

```powershell
npm run verify:ci
```

`npm run verify:ci` runs the deterministic Medications stamp gate: identity/server/cross-project checks, `lint`, and unit tests. It fails fast when tracked files are dirty, and writes `.local/verify-ci-stamp.json` only after a clean tracked `HEAD` passes. `npm run setup:root-lock` installs the managed local `pre-push` hook from `scripts/git-pre-push-guard.cjs`; that hook blocks pushes involving `main` and requires a fresh matching `verify:ci` stamp, rerunning `verify:ci` for feature-branch pushes when needed. Keep browser gates such as `check:fast` and `final:preflight` separate from pre-push so local pushes do not inherit Playwright/proof-port flakiness.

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
- Treat `.project-boundary.json`, `.project-identity.json`, deployment scripts, database sync/restore scripts, and authentication middleware as high-safety files. Modify them only when the requested task clearly requires it.

## Design and CSS consolidation

- Use `docs/current-design-system.md` as the canonical reference for the current rendered Clinical Drug Guide UI.
- Treat the current rendered UI as the source of truth during CSS cleanup. Do not introduce a new visual style, palette, trend, component language, or design direction unless the user explicitly requests it.
- During consolidation, mark uncertain or dynamic CSS as investigate rather than deleting it. Preserve responsive, focus, hover, active, disabled, error, loading, modal, compare, mobile dock, and accessibility states unless a specific task proves a safe change.
- Historical mockups, old prompt output, extraction notes, and CSS comments labelled "final", "premium", or "polish" are not authoritative when they conflict with `docs/current-design-system.md` or the currently rendered app.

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
- Verify `git remote -v` before pushing. A missing Git remote is valid before first connection; a wrong remote should be treated as a stop condition.

## Upload shortcut

When the user types exactly `upload` as the entire task message, treat it as a shortcut for a safe Git handoff workflow.

The goal is to leave useful completed work safely committed and, where safe, pushed to the current feature branch. The goal is not to merge into `main`, `master`, `develop`, `release/*`, or any protected/base branch; delete branches; discard work; force-push; close PRs; deploy; or perform destructive cleanup without explicit user confirmation.

Start with read-only inspection before making changes:

- Check the current branch or detached HEAD state, `git status`, staged/unstaged/untracked files, recent branch commits, remotes, upstream branch, ahead/behind/diverged state, likely protected/base branch status, other worktrees, available checks, and project conventions.
- Inspect the actual diff before staging or committing; do not rely on `git status` alone.
- Do not assume branch names, remotes, package managers, test commands, deployment targets, or project structure.
- Identify whether the worktree is clean, WIP, mixed, unsafe, or ready to commit.

If `upload` starts on `main`, `master`, `develop`, `release/*`, or another protected/base branch, do not commit or push from that branch. Instead, automatically create and switch to a local branch named `temporary` from the current HEAD before staging, committing, or pushing when all of the following are true:

- `temporary` does not already exist locally.
- The current branch and remote identity are clear.
- Creating the branch will preserve the current worktree without overwriting or discarding changes.

If `temporary` already exists, switch to it only when doing so is safe and unambiguous. If the existing `temporary` branch has different history, an upstream mismatch, unmerged work, or the checkout would conflict with local changes, stop and report the exact risk instead of forcing the switch. If a remote `origin/temporary` exists, set or use it as upstream only when it clearly matches the local `temporary` branch.

Safe actions allowed without further confirmation when the repository state makes them clearly safe:

- Stage coherent completed changes that clearly belong together only on a non-protected feature branch.
- Create one or more logical commits with messages based on the actual diff only on a non-protected feature branch.
- Run the smallest relevant available checks.
- Fast-forward pull only when there are no local changes, local commits, or conflict risks.
- Push the current non-protected feature branch when it has a valid upstream that matches the current branch, or set the upstream when the correct remote and branch name are obvious.
- Leave the worktree clean by committing safe completed changes only on a non-protected feature branch.

Actions requiring explicit confirmation:

- `git reset --hard`, `git clean -fd`, discarding, overwriting, or reverting uncommitted changes.
- Deleting or renaming local or remote branches.
- Force-pushing, rebasing a shared/public branch, resolving divergent branch history, or pulling with merge commits.
- Merging into `main`, `master`, `develop`, `release/*`, or any protected/base branch.
- Opening, closing, or converting PRs; changing GitHub repository settings; changing branch protection/default branch settings; deploying; or modifying production data/deployment configuration.
- Committing secrets, credentials, tokens, private keys, `.env` files, logs, caches, build artifacts, editor/OS files, temporary/debug files, or suspicious generated files.
- Updating branch references when the correct replacement branch is ambiguous or risky.

For mixed, unrelated, incomplete, experimental, or WIP changes, do not commit everything together automatically. Commit only clearly coherent completed changes when safe; otherwise stop and summarize the groups of changes and recommend what should be committed, split, ignored, stashed, or reviewed.

For branch cleanup, deletion, rename, and reference updates:

- List stale, inappropriate, merged, or unnecessary branch candidates, but do not delete or rename them automatically.
- Before recommending deletion or rename, audit accessible references in `.github/workflows/*`, CI/CD and deployment configuration, scripts, package scripts, documentation, release files, safe environment/config files, branch-specific config, open PR metadata if accessible, and GitHub default/protection metadata if safely accessible.
- Identify repo-tracked references that point to cleanup-candidate branches, propose the replacement branch when obvious, and update references only when the change is low-risk and approved.
- Do not delete a branch until references have been audited, required updates have been made or proposed, the branch is confirmed safe to delete, and the user explicitly approves deletion.

Final `upload` responses must summarize the current branch/worktree state, whether the worktree is clean, what changed, files committed, commit hash/message if created, whether anything was pushed, remote branch and likely PR target if applicable, checks run and results, checks not run and why, branch cleanup candidates, stale branch references found, reference updates made or recommended, risky actions skipped, and the exact confirmation needed for any further risky action.

## Pull request expectations

- Summarise what changed.
- Include the exact tests and checks performed.
- Mention risks, assumptions, skipped checks, and follow-up work.
- Keep generated output out of the PR unless it is intentionally tracked source evidence.

## Project boundary

This Git root is the only editable scope. Do not edit sibling projects, parent folders, old clones, archive folders, quarantine folders, or cloud-synced duplicate repos from this repo. If identity, server ownership, browser preview identity, or contamination status is ambiguous, stop and report.

## Shared local app guard

This project participates in the shared `C:\Dev\Apps\.local-dev` local app guard. Use these common commands for Codex preview work:

```powershell
npm run app:run
npm run app:guard
npm run audit:local-apps
```

- `app:run` starts or reuses this project's verified local app and prints the safe URL.
- `app:guard` verifies that an already-running local app belongs to this project before relying on a browser tab.
- `audit:local-apps` checks the shared registry for duplicate ports, denied default ports, missing runnable projects, and identity drift.

For a new direct child project under `C:\Dev\Apps`, run `node ..\.local-dev\register-project.mjs` from the new project root before trusting any localhost URL.
