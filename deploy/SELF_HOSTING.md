# Self Hosting The Clinical Drug Guide

This deployment uses Docker Compose:

- `db`: PostgreSQL 16
- `api`: Node/Express API plus the guide UI
- `caddy`: public HTTPS reverse proxy

## 1. Server Requirements

Use an Ubuntu VPS with:

- 1 to 2 GB RAM minimum
- Docker and Docker Compose
- Ports `80` and `443` open
- A domain pointed at the VPS IP address

Do not use the old admin API key in production. Generate a new long random value.

Generate one from the project root:

```powershell
pnpm run admin:key
```

The app cannot show you the current admin key. Store the generated value in your
local `.env`, Docker host secrets, or hosting provider service variables.

## 2. Prepare Files

Copy the whole project folder to your server, including:

```text
Dockerfile
docker-compose.yml
deploy/Caddyfile
database-dump.sql.gz
```

Create `.env` from the template:

```bash
cp .env.example .env
nano .env
```

Set:

```text
DOMAIN=guide.yourdomain.com
POSTGRES_PASSWORD=<long random database password>
ADMIN_API_KEY=<long random admin key>
ALLOWED_ORIGINS=https://guide.yourdomain.com
```

The template also includes `DATABASE_URL` and `PORT` for direct/local API runs.
For Docker Compose, the `api` service sets `DATABASE_URL` to the internal
`db:5432` service address and runs on container port `8080`; Caddy exposes the
public site on ports `80` and `443`.

## 3. First Start

Run:

```bash
docker compose up -d --build
```

On the first database start, PostgreSQL automatically imports:

```text
database-dump.sql.gz
```

Check status:

```bash
docker compose ps
docker compose logs -f api
```

Open:

```text
https://guide.yourdomain.com/api/
```

## 4. Verify

```bash
curl https://guide.yourdomain.com/api/healthz
curl https://guide.yourdomain.com/api/drugs/acamprosate
```

Expected health response:

```json
{"status":"ok"}
```

## 5. Updating The App

After copying new code to the server:

```bash
docker compose up -d --build
```

## 6. Backups

Windows PowerShell from the project root:

```powershell
powershell -ExecutionPolicy Bypass -File ".\deploy\backup-db.ps1"
```

Linux shell:

```bash
docker compose exec -T db pg_dump -U postgres clinical_drug_guide | gzip > database-backup-$(date +%Y%m%d-%H%M%S).sql.gz
```

Copy backups off the server regularly.

## 7. Restore A Backup

Windows PowerShell from the project root:

```powershell
$backup = Get-ChildItem -Path ".\data\backups" -Filter "database-backup-*.sql.gz" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
powershell -ExecutionPolicy Bypass -File ".\deploy\restore-db.ps1" -DumpPath $backup.FullName -ConfirmRestore
```

Linux shell:

```bash
docker compose exec -T db psql -U postgres -d postgres -c "DROP DATABASE IF EXISTS clinical_drug_guide;"
docker compose exec -T db psql -U postgres -d postgres -c "CREATE DATABASE clinical_drug_guide;"
gunzip -c database-backup.sql.gz | docker compose exec -T db psql -U postgres -d clinical_drug_guide
```

Restore is a destructive full replacement. Verify the dump path and take a fresh backup first.

## 8. Important Notes

- Caddy automatically requests and renews HTTPS certificates.
- `DATABASE_URL` points from the API container to the Postgres container using the Compose service name `db`.
- The public site should be the Caddy URL, not port `8080`.
- The database is not publicly exposed.
- If `database-dump.sql.gz` changes after the first start, Docker will not auto-import it again because the `pgdata` volume already exists. Use a restore command or recreate the volume intentionally.
