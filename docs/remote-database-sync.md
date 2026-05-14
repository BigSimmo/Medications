# Remote Database Sync

Use this when you want the hosted PostgreSQL database to match the local canonical snapshot at:

```text
scripts/src/drugs-snapshot.json
```

The command:

- validates the local snapshot
- applies the required `drug_sections.row_patient` schema column if missing
- writes the snapshot to the configured database when `-Write` is supplied
- verifies the row count after the write
- creates a local JSON backup under `data/backups/`

## Required Environment

Set `DATABASE_URL` in the current PowerShell session. Do not commit it and do not paste it into documents.

```powershell
$env:DATABASE_URL = "postgresql://postgres:YOUR_PASSWORD@HOST:PORT/railway?sslmode=require"
```

For Railway public proxy connections that fail certificate validation locally, use `-AllowInsecureTls`. This sets `NODE_TLS_REJECT_UNAUTHORIZED=0` only for the command process.

## Dry Run

Checks the schema and row count without writing data:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\sync-remote-db-from-local.ps1 -AllowRemote -AllowInsecureTls
```

## Write Sync

Writes the local snapshot to the configured remote database:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\sync-remote-db-from-local.ps1 -Write -AllowRemote -AllowInsecureTls
```

Successful output includes:

```text
Local database refreshed from snapshot. Verified 328 drug rows.
Database sync command completed.
```

## Safety Notes

- The command refuses likely hosted databases unless `-AllowRemote` is supplied.
- The database URL is never stored by this script.
- Rotate the Railway database password if the connection string is exposed in chat, screenshots, logs, or documents.
