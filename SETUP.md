# Local Setup

This project is a local Clinical Drug Guide workspace. Local fixture development does not require paid services, deployment, cloud accounts, external authentication, storage, or a provisioned database.

## Requirements

- Node.js 24 or newer. `.nvmrc` pins the local major version to `24`.
- pnpm 11.1.1 for local workspace development.
- npm 11+ for `npm ci`/CI-compatible installs.
- PowerShell on Windows for the guarded local dev scripts.

## Select the checkout and host

On the Windows workstation, run from `C:\Dev\Apps\Medications`; its PowerShell exact-root guard remains unchanged. On an isolated Cloud/Linux/macOS clone, run from its repository root:

```sh
npm run check:checkout
```

This requires the exact approved origin, package-manager identity and matching real Git root. Renamed and detached clones are supported. `npm run preview:cloud` then provides a dependency-free fixture preview; `npm run preview:guard` verifies an existing managed instance. No secrets or provisioned services are needed. See [portable workflow](docs/portable-workflow.md) for ownership, recovery and host preview exposure.

Before existing build/test identity checks in that verified clone, intentionally run `npm run setup:root-lock`. This writes `.local/project-root.lock` and installs the repository's managed pre-push hook; it does not change your home. It refuses to replace an unmanaged hook.

## Install

Choose the repository's existing install mode only when dependencies are needed. Fixture preview and `test:workflow` use Node built-ins and need no install.

```powershell
npm ci
pnpm install
```

`pnpm-lock.yaml` is the local workspace lockfile. `package-lock.json` is intentionally kept for CI compatibility.

## Environment Variables

Copy `.env.example` to `.env` only when running the live API, Docker Compose, database backup/restore helpers, or self-hosted flows.

```powershell
Copy-Item .env.example .env
```

Do not commit `.env` or real secrets.

Fixture development with `npm run dev` does not require `DATABASE_URL` or `ADMIN_API_KEY`.

Live API runs require local values for:

- `DATABASE_URL`
- `PORT`
- `ADMIN_API_KEY`

Docker Compose/self-hosting also uses:

- `DOMAIN`
- `POSTGRES_PASSWORD`
- `ALLOWED_ORIGINS` when browser origins need to be allowed explicitly

Cloud, hosted database, auth, storage, DNS, monitoring, analytics, and billing-linked setup must be done manually after review.

## Development

Use the guarded fixture app (Windows workstation guard on Windows; portable guard on Linux/macOS):

```powershell
npm run dev
```

Use only the link printed after guard success.

The fixture server verifies the project identity and uses repository snapshot data, so it is the safest default for local browser work. This repository's dedicated local app address is `http://127.0.0.1:8081/`.

To start or verify the guarded fixture app and print a verified link in one command:

```powershell
npm run app:run -- -Slug acamprosate
```

Use `npm run app:link -- -Slug acamprosate` when the server should already be running and you only want to verify the active preview. Codex should not trust an already-open browser tab until `npm run app:link` or `npm run app:run` confirms the repository boundary, port ownership, app identity, health endpoint, drug index count, and local address.

If port `8081` is occupied by the wrong project, the guarded scripts refuse to use it. Stop a wrong local dev server only after manual approval.

## Validation

Run the local environment check first:

```powershell
npm run check:env
```

Common validation commands:

```powershell
npm run check:quick
npm run check:branch:fast
npm run final:preflight
npm run lint
npm run test
pnpm run build
```

Use `npm run check:branch:fast` when working on follow-up branches like `codex/backup`, `codex/local-backup`, `codex/spark`, or `codex/temporary` when you want deterministic, non-Playwright validation.
The port audit tolerates the same-project `C:\\Dev\\Apps\\Medications-main-check` verification sibling, but still fails if a live listener or unrelated sibling owns a Medications port.

Use `npm run check:quick` for normal local work. Use `npm run final:preflight` before a major handoff or pull request.

## Live API

Use only with an intentional local or hosted PostgreSQL target.

```powershell
$env:DATABASE_URL = "postgresql://postgres:replace-with-local-password@localhost:5432/clinical_drug_guide"
$env:ADMIN_API_KEY = "replace-with-local-admin-key"
$env:PORT = "8080"
pnpm --filter @workspace/api-server run dev
```

Do not paste real secrets into documentation, chat, commits, or screenshots.

## Build

```powershell
pnpm run build
```

Generated `dist` output is local build output and should remain untracked.

## Troubleshooting

- If the dev port is occupied, run `npm run audit:ports` and verify the listener belongs to this project before stopping anything.
- If a wrong local server is on the project port, use `npm run dev:safe:stop-wrong` only after confirming it is a local dev process.
- If identity or boundary checks fail, stop and confirm the selected host route: exact workstation root on Windows, or approved checkout identity for the portable route.
- If Playwright browsers cannot download in a restricted environment, set `PLAYWRIGHT_ALLOW_DOWNLOAD_FAILURE=1` only for that constrained validation and document that browser checks were skipped.
- If live database checks are needed, set `DATABASE_URL` deliberately and verify it points to the intended local or approved database before running them.
