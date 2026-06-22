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
```

Railway provides `PORT`; do not hard-code it.

## First Deploy Behavior

On startup, when `DATABASE_URL` is set:

1. The API creates the required database tables and indexes if missing.
2. If the `drugs` table is empty and `AUTO_SEED_DRUGS_IF_EMPTY` is not disabled, the API seeds the canonical snapshot bundled at `scripts/src/drugs-snapshot.json`.
3. `/api/readyz` returns `200` only after the database dependency is reachable.

Set `AUTO_SEED_DRUGS_IF_EMPTY=0` if restoring a production database from backup and you do not want automatic empty-database seeding.

## Post-Deploy Checks

After Railway reports the service healthy:

```powershell
$env:PUBLISH_READINESS_URL = "https://<railway-domain>"
npm run publish:readiness -- --skip-workspace-audit
```

Expected runtime endpoints:

- `/api/healthz` returns `200`.
- `/api/readyz` returns `200` with `database.status` set to `up`.
- `/api/metrics` returns `200`.
- `/api/drugs` returns seeded medication rows.

## Notes

- Keep `ADMIN_API_KEY` secret. It enables write endpoints.
- Use `ALLOWED_ORIGINS` for every Railway/custom browser origin that should call the API.
- The Docker runtime image includes only app/runtime packages plus the canonical snapshot needed for first-run seeding.
