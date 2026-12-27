# Railway Deployment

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
AUTO_SEED_DRUGS_IF_EMPTY=1
DB_BOOTSTRAP_MAX_ATTEMPTS=12
DB_BOOTSTRAP_INITIAL_DELAY_MS=1000
DB_BOOTSTRAP_MAX_DELAY_MS=15000
PUBLIC_METRICS=0
```

Railway provides `PORT`; do not hard-code it.

## First Deploy Behavior

On startup, when `DATABASE_URL` is set:

1. The API starts listening immediately so `/api/healthz` can report process liveness.
2. Database bootstrap runs in the background with retry/backoff.
3. The API creates the required database tables and indexes if missing.
4. If the `drugs` table is empty and `AUTO_SEED_DRUGS_IF_EMPTY` is not disabled, the API seeds the canonical snapshot bundled at `scripts/src/drugs-snapshot.json`.
5. `/api/readyz` returns `503` while bootstrap is pending/retrying/failed, and `200` only after bootstrap is complete, the database is reachable, and `drugs`, `drug_stats`, `drug_sections` and `drug_quick` each exist and hold rows. With `AUTO_SEED_DRUGS_IF_EMPTY=0` and an empty database, the deployment fails its healthcheck: restore the catalogue, then redeploy. Seeding never runs while `drugs` has rows, so if only a details table was emptied, every deployment fails until that data is restored.

Set `AUTO_SEED_DRUGS_IF_EMPTY=0` if restoring a production database from backup and you do not want automatic empty-database seeding.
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

## Live Service Sync Notes (2027-01-01 Railway Cutoff)

Committed `railway.toml` is the canonical config for the web service (`builder = "DOCKERFILE"`, `dockerfilePath = "Dockerfile"`, `healthcheckPath = "/api/readyz"`, and 15 `watchPatterns` covering `Dockerfile`, `.dockerignore`, `railway.toml`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `.project-identity.json`, `tsconfig.json`, `tsconfig.base.json`, `artifacts/api-server/**`, `lib/**`, `scripts/ensure-pnpm.mjs`, `scripts/package.json`, and `scripts/src/drugs-snapshot.json`).

Observed drift against live Railway services (2026-12-26 audit) to reconcile in Railway settings before 2027-01-01:

- `@workspace/api-server`: watches only `/artifacts/api-server/**` (missing the other 14 `railway.toml` `watchPatterns`), uses `buildCommand: pnpm --filter @workspace/api-server build` instead of the `Dockerfile` builder, and has no `healthcheckPath` (repo expects `/api/readyz`).
- `@workspace/api-spec`: watches only `/lib/api-spec/**` and uses `healthcheckPath = "/api/livez"` (verify whether this service should be removed or aligned with the monorepo Docker build and `/api/readyz`).
