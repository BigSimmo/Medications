# Production Readiness Playbook

This repository is now equipped with explicit operational endpoints and startup behavior checks to support publish-ready handoff.

## Stage 0 — Baseline hygiene (before any release actions)

1. Keep environment explicit and reproducible
   - Ensure Node.js 24+.
   - Ensure dependencies are aligned (`pnpm install --frozen-lockfile`).
   - Keep `.env.example` updated.

2. Guard the repository identity
   - `npm run check:identity`
   - `npm run assert:project`

3. Run workspace safety checks
   - `npm run audit:workspace`
   - `npm run check:env`

## Stage 1 — API hardening and observability verification

1. Verify runtime behavior endpoints
   - `/__app-identity.json` returns project identity.
   - `/api/healthz` returns healthy status. (API port)
   - `/api/readyz` returns ready status and dependency status. (API port)
   - `/api/metrics` returns request/error counters and runtime metadata when called with the admin bearer token, unless `PUBLIC_METRICS=1` is intentionally enabled. (API port)

2. Validate readiness semantics
   - A healthy DB connection with a populated catalogue should report `ready` on `/api/readyz`.
   - If DB bootstrap is pending, retrying, failed, the DB is down/absent, or any catalogue table (`drugs`, `drug_stats`, `drug_sections`, `drug_quick`) is missing or empty, `/api/readyz` should report `degraded` and return HTTP 503 (this prevents false-positive rollouts). Its message never includes the database error text; the cause is in the server log. It does not check each medicine, so a partial restore still needs a content check.

3. Validate global error handling behavior in smoke checks
   - Trigger an invalid route + forced failure path in a controlled test run and confirm JSON 500 response.

## Stage 2 — Publish gate checks

- Lightweight gate (default):
  - `npm run publish:readiness`
  - Defaults to the configured API port (`apiPort` in `scripts/local-dev-config.cjs`), not fixture port 8081.
  - This runs env + identity checks and runtime endpoint probes.
  - If local sibling port-audit conflicts are expected:
    - PowerShell: `$env:PUBLISH_READINESS_SKIP_WORKSPACE_AUDIT="1"; npm run publish:readiness`
    - Bash: `PUBLISH_READINESS_SKIP_WORKSPACE_AUDIT=1 npm run publish:readiness`
    - or `npm run publish:readiness -- --skip-workspace-audit`
  - For hosted production metrics, set `PUBLISH_READINESS_ADMIN_API_KEY` or `ADMIN_API_KEY` in the shell so the metrics probe can authenticate.

- Full gate (CI-level):
  - `npm run publish:readiness -- --with-ci`
  - Includes `npm run verify:ci`.

## Stage 3 — Human release decision

- For Railway hosting, follow `docs/railway-deployment.md`.

- Confirm admin-write posture:
  - If `ADMIN_API_KEY` is not provided, API starts in read-only mode.
  - Write endpoints still require bearer token and will return 401 as expected.
  - In production, `/api/metrics` also requires the admin bearer token unless `PUBLIC_METRICS=1`.

- Confirm `/api/metrics` and `/api/readyz` are reachable from your monitoring path with the intended auth headers.

- Confirm no generated artifacts or secrets are staged for publish.

## Stage 4 — Pre-merge handoff

- `npm run verify:ci`
- `npm run final:preflight` only when UI or browser behavior changes need local Playwright coverage.
- Final review of branch status and guard outputs before opening PR/release.
