# Separate Database Setup Guide

This guide explains how this project is wired and how to set up the same pattern for any app where the application code and database are separate services.

## 1. What This Project Contains

- `artifacts/api-server`: Express 5 API server. It serves JSON routes under `/api/*` and also serves the Clinical Drug Guide HTML shell.
- `artifacts/api-server/clinical-drug-guide.html`: the main single-page guide UI.
- `artifacts/api-server/static`: CSS and JavaScript used by the guide.
- `lib/db`: PostgreSQL connection and Drizzle ORM schema.
- `lib/api-spec`: OpenAPI spec.
- `lib/api-client-react`: generated client hooks.
- `lib/api-zod`: generated Zod validation schemas.
- `scripts`: data conversion, validation, sync, import, and maintenance scripts.
- `database-dump.sql.gz`: portable database backup, restored into PostgreSQL.

The important pattern is this:

```text
Browser -> Node/Express API -> PostgreSQL database
```

The app does not contain the database. It only knows how to reach one through `DATABASE_URL`.

## 2. Current Local Values

For this restored local project:

```text
DATABASE_URL=postgresql://postgres@127.0.0.1:55432/clinical_drug_guide
ADMIN_API_KEY=<generate-a-new-local-admin-key>
PORT=8080
```

Generate a new admin key with:

```powershell
pnpm run admin:key
```

The app never displays the existing admin key. Treat it like a password. If it
is lost or exposed, generate a new one and replace the `ADMIN_API_KEY` variable.

Local URLs:

```text
Guide: http://127.0.0.1:8080/api/
API:   http://127.0.0.1:8080/api/drugs
DB:    127.0.0.1:55432, database clinical_drug_guide
```

Start the current safe fixture server from the verified repository root:

```powershell
npm run dev:safe
```

Verify the running local app identity:

```powershell
npm run assert:local-app
```

## 3. Database Model

This project uses four PostgreSQL tables:

- `drugs`: one row per drug, with `slug`, `name`, `class`, `subclass`, `category`, `accent`, `tag`, and `schedule`.
- `drug_stats`: up to four summary stat rows per drug.
- `drug_sections`: the main clinical section content. Rows are ordered by `section_sort` and `row_sort`.
- `drug_quick`: quick prescribing card rows.

Relationships:

- `drug_stats.drug_id -> drugs.id`
- `drug_sections.drug_id -> drugs.id`
- `drug_quick.drug_id -> drugs.id`

All child rows use `ON DELETE CASCADE`, so deleting a drug deletes its stats, sections, and quick-card rows.

The restored database currently contains:

- `328` drugs
- `1312` stat rows
- `8470` section rows
- `3264` quick-card rows

## 4. API Features

Public endpoints:

```text
GET /api/                  Serves the Clinical Drug Guide UI
GET /api/healthz           Health check
GET /api/drugs             Flat drug list
GET /api/drugs/categories  Drugs grouped by category
GET /api/drugs/:idOrSlug   Full drug details
```

Admin endpoints:

```text
POST   /api/drugs
PUT    /api/drugs/:id
DELETE /api/drugs/:id
```

Admin requests require:

```text
Authorization: Bearer <ADMIN_API_KEY>
```

The API server also includes:

- Helmet security headers
- compression
- CORS configuration
- JSON body limits
- rate limiting in production
- request timeout handling
- structured logging with Pino
- graceful shutdown that drains the database pool

## 5. How `DATABASE_URL` Works

`DATABASE_URL` is a connection string. It tells the app where the database lives.

Format:

```text
postgresql://USERNAME:PASSWORD@HOST:PORT/DATABASE
```

Examples:

```text
postgresql://postgres:password@localhost:5432/my_app
postgresql://app_user:secret@db.example.com:5432/my_app
postgresql://postgres@127.0.0.1:55432/clinical_drug_guide
```

The app reads it in `lib/db/src/index.ts`, creates a PostgreSQL connection pool, then exports a Drizzle client used by the API routes.

## 6. Local Setup Pattern For Any App

1. Install app dependencies:

```powershell
pnpm install
```

2. Start or create PostgreSQL.

Options:

- Local installed PostgreSQL
- Docker PostgreSQL
- Portable PostgreSQL binaries
- Hosted database such as Supabase, Neon, Railway, Render, or AWS RDS

3. Create a database:

```sql
CREATE DATABASE my_app;
```

4. Restore schema and data:

```powershell
psql "postgresql://postgres@127.0.0.1:5432/my_app" -f database-dump.sql
```

If the dump is compressed:

```powershell
gzip -d database-dump.sql.gz
psql "postgresql://postgres@127.0.0.1:5432/my_app" -f database-dump.sql
```

5. Set environment variables:

```powershell
$env:DATABASE_URL="postgresql://postgres@127.0.0.1:5432/my_app"
$env:ADMIN_API_KEY="choose-a-long-random-secret"
$env:PORT="8080"
```

6. Build:

```powershell
pnpm run build
```

7. Start:

```powershell
pnpm --filter @workspace/api-server run start
```

8. Verify:

```powershell
Invoke-WebRequest http://127.0.0.1:8080/api/healthz
Invoke-WebRequest http://127.0.0.1:8080/api/drugs
```

## 7. Hosted Database Setup Pattern

For Supabase, Neon, Railway, Render, or similar:

1. Create a new PostgreSQL project.
2. Copy the direct PostgreSQL connection string.
3. Restore your dump using `psql`.
4. Store the connection string as `DATABASE_URL` in your app host.
5. Store your admin token as `ADMIN_API_KEY`.
6. Deploy the Node app.

Production environment variables usually look like:

```text
DATABASE_URL=postgresql://app_user:secret@host.provider.com:5432/app_db?sslmode=require
ADMIN_API_KEY=<long-random-secret>
ALLOWED_ORIGINS=https://your-app.up.railway.app,https://guide.example.com
PORT=8080
NODE_ENV=production
```

Many hosted databases require SSL. If so, include `?sslmode=require` or configure the Node PostgreSQL client for SSL.

## 8. Deployment Pattern

Use two separate services:

```text
Service A: Web/API app
Service B: PostgreSQL database
```

The app service needs:

- Node.js 20 or newer
- `pnpm install`
- `pnpm run build`
- start command for the API server
- `DATABASE_URL`
- `ADMIN_API_KEY`
- `ALLOWED_ORIGINS` for Railway/custom browser domains
- `PORT`

The database service needs:

- PostgreSQL 15 or newer
- schema and data restored
- backups enabled
- restricted public access where possible

## 9. Backup And Restore

Create a backup:

```powershell
pg_dump "postgresql://user:password@host:5432/dbname" > database-dump.sql
```

Compressed backup:

```powershell
pg_dump "postgresql://user:password@host:5432/dbname" | gzip > database-dump.sql.gz
```

Restore:

```powershell
psql "postgresql://user:password@host:5432/dbname" -f database-dump.sql
```

Restore compressed:

```powershell
gzip -dc database-dump.sql.gz | psql "postgresql://user:password@host:5432/dbname"
```

On Windows without `gzip`, decompress first with PowerShell or 7-Zip, then run `psql`.

## 10. Development Workflow

Common commands:

```powershell
pnpm run audit
pnpm run design:audit
pnpm run design:e2e
pnpm run test:e2e:fixture
pnpm run test:all-drugs
pnpm run typecheck
pnpm run test
pnpm run build
pnpm run verify
pnpm --filter @workspace/api-server run test:unit
pnpm --filter @workspace/api-server run test:e2e:live
pnpm --filter @workspace/scripts run check-drug-entry -- --all --check-only
```

Fixture Playwright checks (`test:e2e:fixture`, `design:e2e`, and `test:all-drugs`) use drug data from the repository, so they can run without `DATABASE_URL`. Use `test:e2e:live` only when a local or hosted Postgres database is available.

In this local Codex/Windows environment, global `pnpm` may not be on PATH. Use the local runner instead:

```powershell
node .\scripts\run-local-checks.mjs verify
.\scripts\run-local-checks.ps1 verify
```

For a quick UI smoke check without a database:

```powershell
node .\scripts\run-local-checks.mjs smoke
```

When API contracts change:

```powershell
pnpm --filter @workspace/api-spec run codegen -- --check-only --base origin/main --head HEAD
```

Exit code 1 means `openapi.yaml` differs from the base (committed, staged or unstaged). It does not compare the generated clients, so it stays at 1 for a genuine contract change until that change is merged. When it reports drift, run the real generation step and review the generated files with the contract:

```powershell
pnpm --filter @workspace/api-spec run codegen -- --base origin/main --head HEAD
```

For a guard-only local check harness (non-strict by default, with optional strict mode), use:

```powershell
npm run codegen-drift-check
```

To execute the assertion harness only (strict/non-strict behavior contract):

```powershell
npm run codegen-drift-harness
```

or with explicit refs:

```powershell
node .\scripts\codegen-drift-check.mjs --base origin/main --head HEAD --strict-missing-refs
```

Without strict mode, missing refs are reported and treated as signal only so local diagnostics stay non-failing by default.
When `CI=1` (or in GitHub Actions), strict behavior is enabled automatically.

For the local-checks mode wrapper:

```powershell
npm run check:codegen-drift
```

This is a manual signal, not a required gate: a branch that changes the contract on purpose fails it even after regeneration, so do not make it a required CI check. With `CI=1` it also fails fast when refs are unavailable.

When converter docs drift:

```powershell
pnpm --filter @workspace/scripts run regen-converter-docs
```

## 11. Security Checklist

- Never commit real production `DATABASE_URL` values.
- Never commit real production `ADMIN_API_KEY` values.
- Generate a long random admin key with `pnpm run admin:key`.
- Store the key in the app/API service variables, not in the Postgres service.
- Use a database user with only the permissions the app needs.
- Keep database backups.
- Use SSL for hosted databases.
- Restrict database network access where possible.
- Rotate secrets if they are exposed.
- Keep write endpoints protected by bearer token or stronger auth.

## 12. Mental Model For Any Future App

Every separate-database app needs the same five pieces:

```text
1. Database server
2. Database name, user, password, host, and port
3. DATABASE_URL stored as an environment variable
4. App code that reads DATABASE_URL and opens a connection pool
5. API routes that query through that pool or ORM
```

If those five pieces are correct, the app and database can live anywhere: same machine, Docker, cloud database, or two different hosting providers.
