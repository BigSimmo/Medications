# Railway Deployment

> **Do not relaunch `prescribing.tools` on the current snapshot (`XPAR-04`, `XPAR-13`).** The public host is intentionally kept offline (closed target port) until the owner signs off clinical reconciliation of the 64 diverging slugs against `PsychSift`, the internal `topiramate`/`oxybutynin` contradictions, the duplicate `warfarin` entries, the Gabapentin Schedule 8/4 self-contradiction, and the superseded WA Monitored Medicines Prescribing Code (Dec 2024) references. Keep `AUTO_SEED_DRUGS_IF_EMPTY=0` on every deployment so an empty database cannot silently re-seed unapproved doses.

This app is ready to deploy to Railway using the committed Dockerfile and `railway.toml`.

## Services

Create two Railway services in the same project:

1. PostgreSQL database.
2. Medications web service connected to this GitHub repository.

The web service uses the Dockerfile builder. `railway.toml` configures `/api/readyz` as the deployment healthcheck so Railway only marks the deployment healthy after the API can reach the database.

## Required Variables

Set these on the web service:

```text
DATABASE_URL=${{Postgres.DATABASE_URL}}
ADMIN_API_KEY=<generate-a-long-random-secret>
NODE_ENV=production
TRUST_PROXY=loopback, linklocal, uniquelocal
ALLOWED_ORIGINS=https://<railway-domain>,https://<custom-domain-if-used>
AUTO_ENSURE_DB_SCHEMA=1
AUTO_SEED_DRUGS_IF_EMPTY=0
DB_BOOTSTRAP_MAX_ATTEMPTS=12
DB_BOOTSTRAP_INITIAL_DELAY_MS=1000
DB_BOOTSTRAP_MAX_DELAY_MS=15000
PUBLIC_METRICS=0
```

> **Note:** `artifacts/api-server/src/lib/database-bootstrap.ts` (`envEnabled("AUTO_SEED_DRUGS_IF_EMPTY", true)`) still defaults to `true` in code when the variable is unset. Always set `AUTO_SEED_DRUGS_IF_EMPTY=0` explicitly in Railway environment variables until a separate code PR flips the default.

Railway provides `PORT`; do not hard-code it.

## First Deploy Behavior

On startup, when `DATABASE_URL` is set:

1. The API starts listening immediately so `/api/healthz` can report process liveness.
2. Database bootstrap runs in the background with retry/backoff.
3. The API creates the required database tables and indexes if missing.
4. With the safe documented default `AUTO_SEED_DRUGS_IF_EMPTY=0`, the API does **not** automatically seed `scripts/src/drugs-snapshot.json` into an empty `drugs` table. Only set `AUTO_SEED_DRUGS_IF_EMPTY=1` temporarily for an explicitly approved, owner-signed-off fresh catalogue bootstrap (or restore a reviewed backup before enabling traffic).
5. `/api/readyz` returns `503` while bootstrap is pending/retrying/failed, and `200` only after bootstrap is complete, the database is reachable, and `drugs`, `drug_stats`, `drug_sections` and `drug_quick` each exist and hold rows. With `AUTO_SEED_DRUGS_IF_EMPTY=0` and an empty database, the deployment fails its healthcheck: restore the reviewed catalogue, then redeploy. Seeding never runs while `drugs` has rows, so if only a details table was emptied, every deployment fails until that data is restored.

Only set `AUTO_SEED_DRUGS_IF_EMPTY=1` intentionally when bootstrapping a brand-new database from an owner-signed-off `scripts/src/drugs-snapshot.json`, then revert it to `0`.
Set `AUTO_ENSURE_DB_SCHEMA=0` only when an external migration/release phase creates and maintains the schema.

## Post-Deploy Checks

After Railway reports the service healthy:

```powershell
$env:PUBLISH_READINESS_URL = "https://<railway-domain>"
$env:PUBLISH_READINESS_ADMIN_API_KEY = "<ADMIN_API_KEY>"
npm run publish:readiness -- --skip-workspace-audit
```

Expected runtime endpoints:

- `/api/healthz` returns `200`.
- `/api/readyz` returns `200` with `database.status` set to `up`.
- `/api/metrics` returns `200` only with `Authorization: Bearer <ADMIN_API_KEY>` unless `PUBLIC_METRICS=1` is intentionally set.
- `/api/drugs` returns seeded medication rows.

### Verify the public hostname

When a custom domain serves users, check it from outside Railway after the generated Railway hostname passes. Open the public homepage and confirm it returns HTTP `200` and shows the Clinical Drug Guide. Request `/api/healthz` on that same public hostname and confirm `projectId` is `medications`. If an alternate hostname is configured as a redirect, check that it ends at the intended public homepage.

These public checks need no admin key. If the Railway hostname passes but the public hostname returns Railway's `Application not found` page, record the public check as failed. Compare the Railway custom-domain binding and authoritative DNS records for that exact hostname before requesting a routing change. Record both hostnames and their check results in the release receipt.

## Notes

- Keep `ADMIN_API_KEY` secret. It enables write endpoints.
- Keep `PUBLIC_METRICS=0` for public deployments unless your monitoring path cannot send the admin bearer token.
- Use `ALLOWED_ORIGINS` for every Railway/custom browser origin that should call the API.
- The Docker runtime image includes only app/runtime packages plus the canonical snapshot needed for first-run seeding.

## Live Service Sync Notes (Pre-31-Dec-2026 Railway Cutoff)

Railway stops reading committed config-as-code files (`railway.toml`) after **31 December 2026**. Committed `railway.toml` is the canonical config for the web service (`builder = "DOCKERFILE"`, `dockerfilePath = "Dockerfile"`, `healthcheckPath = "/api/readyz"`, `healthcheckTimeout = 300`, `restartPolicyType = "ON_FAILURE"`, `restartPolicyMaxRetries = 3`, `drainingSeconds = 10`, and 15 `watchPatterns` covering `Dockerfile`, `.dockerignore`, `railway.toml`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `.project-identity.json`, `tsconfig.json`, `tsconfig.base.json`, `artifacts/api-server/**`, `lib/**`, `scripts/ensure-pnpm.mjs`, `scripts/package.json`, and `scripts/src/drugs-snapshot.json`).

Observed drift against live Railway services (2026-12-26 audit) to reconcile in Railway settings before **2026-12-31**:

- `@workspace/api-server`: watches only `/artifacts/api-server/**` (missing the other 14 `railway.toml` `watchPatterns`), uses `buildCommand: pnpm --filter @workspace/api-server build` instead of the `Dockerfile` builder, and has no `healthcheckPath` (repo expects `/api/readyz`).
- `@workspace/api-spec`: watches only `/lib/api-spec/**` and uses `healthcheckPath = "/api/livez"` (verify whether this service should be removed or aligned with the monorepo Docker build and `/api/readyz`).

### Pre-31-Dec-2026 Verification Checklist

Copy every field from `railway.toml` into Railway dashboard settings before the cutoff and record the verification date (take a screenshot or note previous values first as rollback):

- [ ] **Builder & Dockerfile:** Set `@workspace/api-server` builder to `DOCKERFILE` with `dockerfilePath = "Dockerfile"` (remove stale `buildCommand` override).
- [ ] **All 15 `watchPatterns`:** Confirm all 15 patterns from `railway.toml` are configured verbatim (including `Dockerfile`, `.dockerignore`, `railway.toml`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `.project-identity.json`, `tsconfig.json`, `tsconfig.base.json`, `artifacts/api-server/**`, `lib/**`, `scripts/ensure-pnpm.mjs`, `scripts/package.json`, and `scripts/src/drugs-snapshot.json`). Confirm docs-only edits (such as `docs/railway-deployment.md`) stay outside `watchPatterns`.
- [ ] **Healthcheck:** `healthcheckPath = "/api/readyz"`, `healthcheckTimeout = 300`.
- [ ] **Restart & Drain Policy:** `restartPolicyType = "ON_FAILURE"`, `restartPolicyMaxRetries = 3`, `drainingSeconds = 10`.
- [ ] **Wait for CI:** Confirm Railway `checkSuites` (Wait for CI) setting is enabled on any service connected to `main`.
- [ ] **Safe Seeding Variable:** Confirm `AUTO_SEED_DRUGS_IF_EMPTY=0` is explicitly set (do not leave unset while `database-bootstrap.ts` still defaults to `true` in code).
- [ ] **Keep `prescribing.tools` Offline:** Confirm the target port/public domain routing remains closed until clinical sign-off completes; do **not** reopen public traffic merely to satisfy the Railway settings migration.
- [ ] **Resolve `@workspace/api-spec`:** Remove this service if unused, or align its builder, `watchPatterns`, and `healthcheckPath` (`/api/readyz`) explicitly.

## Clinical & Regulatory Review Prerequisites Before Relaunch (`XPAR-04`, `XPAR-13`)

No medication data file is modified by this ops documentation update. Before reopening `prescribing.tools` or setting `AUTO_SEED_DRUGS_IF_EMPTY=1`:

- **WA Monitored Medicines Prescribing Code (Dec 2024 -> 7 Dec 2026) review needed:** `scripts/src/drugs-snapshot.json` still references the superseded **Dec 2024** edition (`MP00002.2` was updated 7 December 2026) in at least `buprenorphine-sl-depot` (line 635), `buprenorphine-naloxone` (line 1018), and `methadone` (line 2127). Refresh these citations only during the owner-signed-off clinical review pass.
- **Gabapentin scheduling self-contradiction:** `scripts/src/drugs-snapshot.json` lines 64308 and 64559 say `"increasing Schedule 8 restrictions"` while Gabapentin is classified as a Schedule 4 Monitored Medicine in WA (same typo exists in `PsychSift/data/medications-snapshot.json`). Requires owner clinical sign-off before fixing.
- **Cross-system snapshot parity:** Reconcile all 64 diverging slugs against `PsychSift/data/medications-snapshot.json`, the internal contradictions inside `topiramate` and `oxybutynin`, and the duplicate `warfarin-vka` / `warfarin-anticoagulant` entries before any relaunch.

## Container Supply-Chain & Trivy Scan Follow-Up (`XPAR-18`)

- **Current pinned base image:** `Dockerfile` (lines 4 and 38) pins `node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5` (last updated in commit `97c5a99`, `2026-10-18`) for both build and runtime stages, with `USER node`.
- **Gap vs `PsychSift`:** The digest is roughly two months older than `PsychSift/Dockerfile`'s `node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8`, `Medications` does not use a minimal distroless runtime stage (compare `PsychSift`'s `gcr.io/distroless/cc-debian13:nonroot`), and CI currently has no Trivy container image scan gate.
- **Required follow-up before any rebuild or relaunch:**
  1. Deliberately refresh the multi-arch `node:24-bookworm-slim` tag + digest in both `Dockerfile` stages (to current patched Node 24, matching or newer than `PsychSift`) and evaluate moving the runtime stage to a minimal distroless image.
  2. Add a pinned Trivy image scan CI gate (following `PsychSift/scripts/trivy-image-scan.mjs`) so HIGH/CRITICAL OS and runtime CVEs are caught before deploy.
  3. Record the live Railway deployed digest after rebuild so live matches `main` (current live build may predate commit `97c5a99`).
